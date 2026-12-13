export const ExitCode = {
  SUCCESS: 0,
  ERROR: 1,
  VALIDATION: 2,
  AUTH: 3,
  NETWORK: 4,
} as const;

export type ExitCodeValue = (typeof ExitCode)[keyof typeof ExitCode];

export class CliError extends Error {
  readonly exitCode: ExitCodeValue;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    exitCode: ExitCodeValue = ExitCode.ERROR,
    code = 'CLI_ERROR',
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'CliError';
    this.exitCode = exitCode;
    this.code = code;
    this.details = details;
  }
}
