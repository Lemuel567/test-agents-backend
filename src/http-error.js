// An error with a status code and a message that is safe to show.
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
