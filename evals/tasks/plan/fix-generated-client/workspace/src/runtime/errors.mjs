/** Error thrown when the API answers with a status that is not a success. */
export class HttpError extends Error {
  /**
   * @param status - the HTTP status code
   * @param url - the requested URL
   */
  constructor(status, url) {
    super(`request failed with status ${status}: ${url}`);
    this.name = "HttpError";
    this.status = status;
  }
}
