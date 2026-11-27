import { AppError } from './errors'

export const requireRow = <T>(row: T | undefined, message: string): T => {
  if (row === undefined) {
    throw new AppError('INTERNAL', message)
  }
  return row
}
