export type BlockReason = 'captcha' | 'challenge' | 'forbidden' | 'rate_limited';

/** The site's bot protection refused us. We never try to solve or evade it: the source backs off. */
export class BlockedError extends Error {
  constructor(
    public readonly reason: BlockReason,
    message: string,
  ) {
    super(message);
    this.name = 'BlockedError';
  }
}

export class RobotsDisallowedError extends Error {
  constructor(url: string) {
    super(`robots.txt disallows ${url}`);
    this.name = 'RobotsDisallowedError';
  }
}

export class HttpStatusError extends Error {
  constructor(
    public readonly status: number,
    url: string,
  ) {
    super(`HTTP ${status} for ${url}`);
    this.name = 'HttpStatusError';
  }
}

/** The source can't run until the user does something (connect an account, add channels…). */
export class SourceConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SourceConfigError';
  }
}

/** The page/JSON did not have the shape we expected (site changed?). */
export class ParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ParseError';
  }
}
