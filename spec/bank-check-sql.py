"""Rollback-only перевірка міграції 57: тимчасові копії таблиць і справжні тіла функцій.

Друкує SQL. Він нічого не лишає в базі: усе живе в pg_temp і закінчується rollback.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
migration = (ROOT / '57-bank-checked-at.sql').read_text(encoding='utf-8-sig')
mapping = {
    'public.account_transfers': 'pg_temp.test_transfers',
    'public.salary_payouts': 'pg_temp.test_payouts',
    'public.transactions': 'pg_temp.test_transactions',
    'public.accounts': 'pg_temp.test_accounts',
    'auth.users': 'pg_temp.test_users',
    'public.set_bank_balance': 'pg_temp.set_bank_balance',
    'public.record_account_transfer': 'pg_temp.record_account_transfer',
}


def body(start, end):
    a = migration.index(start)
    b = migration.index(end, a) + len(end)
    sql = migration[a:b]
    for original, replacement in mapping.items():
        sql = sql.replace(original, replacement)
    return sql


functions = [
    body('create or replace function public.set_bank_balance(', 'end $$;'),
    body('CREATE OR REPLACE FUNCTION public.record_account_transfer(', 'end $function$;'),
]
setup = """
create temporary table test_accounts (like public.accounts including all) on commit drop;
alter table test_accounts add column if not exists bank_checked_at timestamptz;
create temporary table test_transactions (like public.transactions including all) on commit drop;
create temporary table test_transfers (like public.account_transfers including all) on commit drop;
create temporary table test_payouts (like public.salary_payouts including all) on commit drop;
create temporary table test_users(id uuid primary key,email text) on commit drop;
create temporary sequence test_tx_seq;
alter table test_transactions alter column id set default nextval('pg_temp.test_tx_seq');
insert into test_users values ('00000000-0000-0000-0000-000000000001','gotnewmess@gmail.com');
-- -1: звірений дебетовий; -2: такий самий без звірки; -3: кредитний; -4: Monobank; -5: одержувач
insert into test_accounts(id,user_id,name,kind,balance,debt,debt_month,balance_updated_at,bank_checked_at,active,mono_account_id) values
 (-1,'00000000-0000-0000-0000-000000000001','Checked','debit',1000,0,null,now()-interval '1 day',now()-interval '1 day',true,null),
 (-2,'00000000-0000-0000-0000-000000000001','Unchecked','debit',1000,0,null,now()-interval '1 day',null,true,null),
 (-3,'00000000-0000-0000-0000-000000000001','Credit','credit',0,5000,date '2026-11-01',now()-interval '1 day',null,true,null),
 (-4,'00000000-0000-0000-0000-000000000001','Mono','debit',0,0,null,now()-interval '1 day',null,true,'mono-test'),
 (-5,'00000000-0000-0000-0000-000000000001','Target','cash',0,0,null,now()-interval '1 day',null,true,null);
-- досилання: витрата 900 з датою за три дні до звірки, внесена після мітки балансу
insert into test_transactions(user_id,account_id,type,amount,date,description,source,created_at) values
 ('00000000-0000-0000-0000-000000000001',-1,'expense',900,((now()-interval '4 day') at time zone 'Europe/Kyiv')::date,'late','manual',now()-interval '1 hour'),
 ('00000000-0000-0000-0000-000000000001',-2,'expense',900,((now()-interval '4 day') at time zone 'Europe/Kyiv')::date,'late','manual',now()-interval '1 hour');
"""
tests = """
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000001"}',true);
do $$
declare day date:=(now() at time zone 'Europe/Kyiv')::date; a pg_temp.test_accounts%rowtype; failed boolean;
begin
 -- переказ: досилання до дня звірки власних коштів не зменшує; без звірки зменшує, як і раніше
 perform pg_temp.record_account_transfer('30000000-0000-0000-0000-000000000001',-1,-5,500,day);
 failed:=false;
 begin perform pg_temp.record_account_transfer('30000000-0000-0000-0000-000000000002',-2,-5,500,day);
 exception when others then if sqlerrm<>'Insufficient own funds' then raise; end if; failed:=true; end;
 if not failed then raise exception 'unchecked account must keep the old rule'; end if;
 -- після переказу 500 на звіреному лишилось 500: операція дня звірки чи пізніша рахується
 failed:=false;
 begin perform pg_temp.record_account_transfer('30000000-0000-0000-0000-000000000003',-1,-5,600,day);
 exception when others then if sqlerrm<>'Insufficient own funds' then raise; end if; failed:=true; end;
 if not failed then raise exception 'operations since the check day must count'; end if;
 perform pg_temp.record_account_transfer('30000000-0000-0000-0000-000000000004',-1,-5,500,day);

 -- set_bank_balance: дебетовий рахунок, обидві мітки одним моментом
 a:=pg_temp.set_bank_balance(-2,750.50);
 if a.balance<>750.50 or a.balance_updated_at<>now() or a.bank_checked_at<>now() or a.debt<>0 then raise exception 'debit bank balance failed'; end if;
 if (select bank_checked_at from test_accounts where id=-2) is distinct from now() then raise exception 'bank check stamp not stored'; end if;
 -- після звірки досилання на -2 не рахується: 750.50 власних, переказ 700 проходить
 update test_transactions set created_at=now()+interval '1 second' where account_id=-2 and description='late';
 perform pg_temp.record_account_transfer('30000000-0000-0000-0000-000000000005',-2,-5,700,day);

 -- кредитний рахунок: борг обовʼязковий, місяць боргу лишається, нульовий борг прибирає місяць
 failed:=false;
 begin perform pg_temp.set_bank_balance(-3,100); exception when others then if sqlerrm<>'Debt is required for a credit account' then raise; end if; failed:=true; end;
 if not failed then raise exception 'credit account without debt must fail'; end if;
 a:=pg_temp.set_bank_balance(-3,100,4200);
 if a.balance<>100 or a.debt<>4200 or a.debt_month<>date '2026-11-01' or a.bank_checked_at<>now() or a.balance_updated_at<>now() then raise exception 'credit bank balance failed'; end if;
 a:=pg_temp.set_bank_balance(-3,100,4200,date '2026-12-17');
 if a.debt_month<>date '2026-12-01' then raise exception 'debt month must be the first day of the month'; end if;
 a:=pg_temp.set_bank_balance(-3,300,0);
 if a.debt<>0 or a.debt_month is not null then raise exception 'zero debt must clear the month'; end if;
 failed:=false;
 begin perform pg_temp.set_bank_balance(-3,0,10); exception when others then if sqlerrm<>'Debt month is required' then raise; end if; failed:=true; end;
 if not failed then raise exception 'new debt without a month must fail'; end if;

 -- відмови: Monobank, борг на дебетовому, відʼємне, три знаки, чужий ідентифікатор
 failed:=false; begin perform pg_temp.set_bank_balance(-4,10); exception when others then if sqlerrm<>'Monobank balance comes from the bank' then raise; end if; failed:=true; end;
 if not failed then raise exception 'mono account must fail'; end if;
 failed:=false; begin perform pg_temp.set_bank_balance(-1,10,5); exception when others then if sqlerrm<>'Debt is only for a credit account' then raise; end if; failed:=true; end;
 if not failed then raise exception 'debt on a debit account must fail'; end if;
 failed:=false; begin perform pg_temp.set_bank_balance(-1,-1); exception when others then if sqlerrm<>'Invalid balance' then raise; end if; failed:=true; end;
 if not failed then raise exception 'negative balance must fail'; end if;
 failed:=false; begin perform pg_temp.set_bank_balance(-1,1.005); exception when others then if sqlerrm<>'Invalid balance' then raise; end if; failed:=true; end;
 if not failed then raise exception 'three decimals must fail'; end if;
 failed:=false; begin perform pg_temp.set_bank_balance(-99,1); exception when others then if sqlerrm<>'Account not found' then raise; end if; failed:=true; end;
 if not failed then raise exception 'unknown account must fail'; end if;
end $$;
"""
print('begin;\n' + setup + '\n'.join(functions) + tests + "select 'BANK CHECK SQL OK' as result;\nrollback;")
