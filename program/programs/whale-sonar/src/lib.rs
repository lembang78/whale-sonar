use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::anchor::{commit, delegate, ephemeral};
use ephemeral_rollups_sdk::cpi::DelegateConfig;
use ephemeral_rollups_sdk::ephem::MagicIntentBundleBuilder;
use sha2::{Digest, Sha256};

declare_id!("G11EiWeLsHtvfDMf2TsXES6C13r2MrKf3JLZcs535J9p");

pub const SESSION_SEED: &[u8] = b"whale-sonar-session";
/// Sonar pings allowed per round (matches the browser game's max level-1 allowance).
pub const MAX_PINGS: u8 = 4;

// side: 0 = sell (SHORT wins), 1 = buy (LONG wins). pick: 1 = LONG, 2 = SHORT.
// state: 0 = empty, 1 = committed (hidden), 2 = revealed/settled.
#[ephemeral]
#[program]
pub mod whale_sonar {
    use super::*;

    /// Create/reset the caller's own per-player session PDA on Solana base
    /// layer and store the SHA-256 commitment of the hidden whale order.
    /// The PDA is seeded with the authority key, so nobody can reset or
    /// hijack another player's session. The order itself stays hidden
    /// until reveal_and_settle proves it against this hash.
    pub fn initialize(ctx: Context<Initialize>, commitment: [u8; 32], round: u64) -> Result<()> {
        let s = &mut ctx.accounts.session;
        s.authority = ctx.accounts.user.key();
        s.commitment = commitment;
        s.round = round;
        s.pings = 0;
        s.pick = 0;
        s.side = 0;
        s.tier = 0;
        s.state = 1;
        s.score_delta = 0;
        msg!("Whale round {} committed on base layer", round);
        Ok(())
    }

    /// Delegate the session PDA to a MagicBlock Ephemeral Rollup validator
    /// (remaining_accounts[0]) for real-time, zero-fee gameplay.
    pub fn delegate(ctx: Context<DelegateInput>) -> Result<()> {
        // Only the session authority may delegate, and only their own PDA.
        let authority = ctx.accounts.payer.key();
        let (expected, _) =
            Pubkey::find_program_address(&[SESSION_SEED, authority.as_ref()], &crate::ID);
        require_keys_eq!(ctx.accounts.pda.key(), expected, WhaleError::Unauthorized);
        ctx.accounts.delegate_pda(
            &ctx.accounts.payer,
            &[SESSION_SEED, authority.as_ref()],
            DelegateConfig {
                validator: ctx.remaining_accounts.first().map(|acc| acc.key()),
                ..Default::default()
            },
        )?;
        Ok(())
    }

    /// Record a sonar ping. Runs on the Ephemeral Rollup while delegated.
    /// Authority-only (enforced by the Play account constraints), capped at
    /// MAX_PINGS, and closed once a pick is recorded.
    pub fn record_ping(ctx: Context<Play>) -> Result<()> {
        let s = &mut ctx.accounts.session;
        require!(s.state == 1, WhaleError::WrongState);
        require!(s.pick == 0, WhaleError::PickAlreadyRecorded);
        require!(s.pings < MAX_PINGS, WhaleError::PingLimitReached);
        s.pings = s.pings.saturating_add(1);
        msg!("Sonar ping #{} on ER", s.pings);
        Ok(())
    }

    /// Record the player's LONG (1) / SHORT (2) call on the ER.
    /// Authority-only and pick-once: a recorded call cannot be overwritten.
    pub fn record_pick(ctx: Context<Play>, pick: u8) -> Result<()> {
        require!(pick == 1 || pick == 2, WhaleError::InvalidPick);
        let s = &mut ctx.accounts.session;
        require!(s.state == 1, WhaleError::WrongState);
        require!(s.pick == 0, WhaleError::PickAlreadyRecorded);
        s.pick = pick;
        msg!("Player picked {}", if pick == 1 { "LONG" } else { "SHORT" });
        Ok(())
    }

    /// Reveal the whale order on the ER and settle. The revealed fields must
    /// hash to the commitment stored before delegation, so the whale cannot
    /// move after the player pings.
    pub fn reveal_and_settle(
        ctx: Context<Play>,
        side: u8,
        tier: u8,
        col: u8,
        row: u8,
        salt: [u8; 8],
    ) -> Result<()> {
        let s = &mut ctx.accounts.session;
        require!(s.state == 1, WhaleError::WrongState);
        let mut h = Sha256::new();
        h.update([side, tier, col, row]);
        h.update(salt);
        let digest: [u8; 32] = h.finalize().into();
        require!(digest == s.commitment, WhaleError::CommitmentMismatch);
        s.side = side;
        s.tier = tier;
        s.state = 2;
        let won = (s.pick == 1 && side == 1) || (s.pick == 2 && side == 0);
        let mult: i64 = [80, 110, 150, 200, 280][(tier.min(4)) as usize];
        s.score_delta = if s.pick == 0 {
            0
        } else if won {
            50 * mult / 100
        } else {
            -50
        };
        msg!(
            "Whale revealed: side={} tier={} pings={} score_delta={}",
            side, tier, s.pings, s.score_delta
        );
        Ok(())
    }

    /// Commit ER state back to Solana base layer (stays delegated).
    pub fn commit(ctx: Context<CommitInput>) -> Result<()> {
        MagicIntentBundleBuilder::new(
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.magic_context.to_account_info(),
            ctx.accounts.magic_program.to_account_info(),
        )
        .commit(&[ctx.accounts.session.to_account_info()])
        .build_and_invoke()?;
        Ok(())
    }

    /// Commit final state and undelegate: ownership returns to this program
    /// on Solana base layer.
    pub fn undelegate(ctx: Context<CommitInput>) -> Result<()> {
        ctx.accounts.session.exit(&crate::ID)?;
        MagicIntentBundleBuilder::new(
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.magic_context.to_account_info(),
            ctx.accounts.magic_program.to_account_info(),
        )
        .commit_and_undelegate(&[ctx.accounts.session.to_account_info()])
        .build_and_invoke()?;
        Ok(())
    }
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(init_if_needed, payer = user, space = 8 + Session::LEN,
        seeds = [SESSION_SEED, user.key().as_ref()], bump)]
    pub session: Account<'info, Session>,
    #[account(mut)]
    pub user: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[delegate]
#[derive(Accounts)]
pub struct DelegateInput<'info> {
    pub payer: Signer<'info>,
    /// CHECK: the session PDA to delegate
    #[account(mut, del)]
    pub pda: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct Play<'info> {
    #[account(mut, seeds = [SESSION_SEED, authority.key().as_ref()], bump,
        constraint = session.authority == authority.key() @ WhaleError::Unauthorized)]
    pub session: Account<'info, Session>,
    /// The session owner; must sign every gameplay instruction.
    pub authority: Signer<'info>,
}

#[commit]
#[derive(Accounts)]
pub struct CommitInput<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [SESSION_SEED, payer.key().as_ref()], bump,
        constraint = session.authority == payer.key() @ WhaleError::Unauthorized)]
    pub session: Account<'info, Session>,
}

#[account]
pub struct Session {
    pub authority: Pubkey,
    pub commitment: [u8; 32],
    pub round: u64,
    pub pings: u8,
    pub pick: u8,
    pub side: u8,
    pub tier: u8,
    pub state: u8,
    pub score_delta: i64,
}

impl Session {
    pub const LEN: usize = 32 + 32 + 8 + 1 + 1 + 1 + 1 + 1 + 8;
}

#[error_code]
pub enum WhaleError {
    #[msg("Pick must be 1 (LONG) or 2 (SHORT)")]
    InvalidPick,
    #[msg("Revealed whale does not match the commitment")]
    CommitmentMismatch,
    #[msg("Session is not in a playable state")]
    WrongState,
    #[msg("Signer is not the session authority")]
    Unauthorized,
    #[msg("Sonar ping limit reached for this round")]
    PingLimitReached,
    #[msg("Pick already recorded for this round")]
    PickAlreadyRecorded,
}
