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
  not_enough_cash: 'Not enough cash for this property. Collect some rent first.',
  property_already_owned: 'Someone bought that property first.',
  property_not_found: 'That property is not in the city.',
  player_not_found: 'Your landlord profile is missing. Sign out and sign in again.',
  not_owner: 'Only the owner can do that.',
  nothing_to_collect: 'No rent is waiting here yet. The daily tick adds it.',
  rent_out_of_range: 'That rent is outside the allowed range for this property.',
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
