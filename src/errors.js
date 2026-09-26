// 클라이언트에 그대로 보여줘도 되는 에러. 그 외 에러는 500으로 뭉갠다.
export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'HttpError'
    this.status = status
  }
}
