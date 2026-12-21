/** Error with a stable machine code. The SQL functions raise these codes as their message. */
export class GameError extends Error {
  code: string;

  constructor(code: string, message?: string) {
    super(message ?? code);
    this.name = 'GameError';
    this.code = code;
  }
}

const MESSAGES: Record<string, string> = {
  not_authenticated: 'Sign in first.',
  not_enough_cash: 'Not enough cash for that.',
  in_debt: 'You are in debt. Collect rent or sell something before you spend.',
  venue_not_found: 'That venue is not on the board.',
  invalid_tenths: 'Pick a stake between 0.1% and 100%.',
  venue_fully_owned: 'This venue is fully owned. Make an offer to one of its owners.',
  not_enough_shares_available: 'There are not that many shares left at the bank.',
  not_enough_shares: 'You do not hold that much of this venue.',
  not_owner: 'Only an owner can do that.',
  need_quarter_share: 'Own at least 25% of a venue to buy upgrades for it.',
  upgrade_not_found: 'That upgrade does not exist.',
  upgrade_already_bought: 'That upgrade is already in place.',
  invalid_price: 'Enter a price of at least £1.',
  own_offer: 'You cannot make an offer to yourself.',
  seller_not_enough_shares: 'The seller no longer holds that many shares.',
  buyer_cannot_pay: 'The buyer can no longer pay that price.',
  offer_not_found: 'That offer no longer exists.',
  offer_not_pending: 'That offer has already been answered.',
  not_your_offer: 'Only the owner who received the offer can answer it.',
  not_your_listing: 'Only the seller can cancel this listing.',
  listing_not_found: 'That listing no longer exists.',
  listing_closed: 'That listing has already been sold or cancelled.',
  own_listing: 'You cannot buy your own listing.',
  demo_name_taken: 'That name belongs to a seeded demo rival. Pick another name.',
};

export function describeError(error: unknown): string {
  if (error instanceof GameError) {
    return MESSAGES[error.code] ?? error.message ?? 'Something went wrong. Try again.';
  }
  if (error instanceof Error && MESSAGES[error.message]) {
    return MESSAGES[error.message];
  }
  if (error instanceof Error && error.message) {
    return `Something went wrong: ${error.message}`;
  }
  return 'Something went wrong. Try again.';
}
