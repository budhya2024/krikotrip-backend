import supertest from 'supertest'
import { createApp } from '@/app'

export const createTestApp = () => {
  const app = createApp()
  const request = supertest(app)
  return { app, request }
}
