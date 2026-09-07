export class InvalidCredentialsError extends Error {
  constructor(message = 'Invalid credentials') {
    super(message);
    this.name = 'InvalidCredentialsError';
  }
}

export class UserInactiveError extends Error {
  constructor(message = 'Invalid credentials') {
    super(message);
    this.name = 'UserInactiveError';
  }
}
