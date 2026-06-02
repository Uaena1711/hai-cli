export class AuthError extends Error {
  constructor(message = "SSH authentication failed") {
    super(message);
    this.name = "AuthError";
  }
}
