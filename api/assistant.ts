import { handle } from '../server/handler.js'

export const GET = (req: Request) => handle(req, process.env)
export const POST = (req: Request) => handle(req, process.env)
