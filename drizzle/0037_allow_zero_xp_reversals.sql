ALTER TABLE "xp_ledger" DROP CONSTRAINT "xp_ledger_delta_check";--> statement-breakpoint
ALTER TABLE "xp_ledger" ADD CONSTRAINT "xp_ledger_delta_check" CHECK ("xp_ledger"."xp_delta" between -500 and 50 and (
        "xp_ledger"."xp_delta" <> 0 or "xp_ledger"."reason" = 'quest_restore' or (
          "xp_ledger"."reverses_ledger_entry_id" is not null and
          "xp_ledger"."reason" in ('quest_reopen_reversal', 'quest_delete_reversal')
        )
      ));
