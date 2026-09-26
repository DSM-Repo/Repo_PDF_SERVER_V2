import cors from 'cors'
import express from 'express'

import { HttpError } from './errors.js'
import { renderBookDocument, renderResumeDocument } from './render/template.js'

const RESUME_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

/**
 * 라우트 목록
 *   GET /health                         헬스 체크
 *   GET /resume/:resumeId               내 이력서 PDF (학생 본인)
 *   GET /library/book?date=&grade=&major=  학년도 레주메북 PDF (표지 + 목차 + 공개 이력서 전체)
 *   GET /library/:studentId             도서관에 공개된 학생 이력서 PDF
 *
 * 모든 PDF 요청은 Authorization: Bearer <access token> 이 필요하고, 그 토큰으로 백엔드를 호출한다.
 */
export function createApp({ repoApi, pdfRenderer, corsAllowedOrigins = [] }) {
  const app = express()

  app.disable('x-powered-by')
  app.use(
    cors({
      // 허용 목록이 비어 있으면 Whopper-JR처럼 모두 허용한다.
      origin: corsAllowedOrigins.length > 0 ? corsAllowedOrigins : true,
      exposedHeaders: ['Content-Disposition'],
    }),
  )

  app.get('/health', (req, res) => {
    res.json({ status: 'ok' })
  })

  app.get('/resume/:resumeId', async (req, res) => {
    const authorization = requireAuthorization(req)
    const resumeId = req.params.resumeId
    if (!RESUME_ID_PATTERN.test(resumeId)) {
      throw new HttpError(400, '이력서 ID 형식이 올바르지 않습니다.')
    }

    const resume = await repoApi.getMyResume(authorization, resumeId)
    const pdf = await pdfRenderer.render(await renderResumeDocument(resume))

    sendPdf(res, pdf, `${fileNamePart(resume.studentNumber, resume.name)}_이력서.pdf`)
  })

  // /library/:studentId 보다 먼저 등록해야 book이 studentId로 잡히지 않는다.
  app.get('/library/book', async (req, res) => {
    const authorization = requireAuthorization(req)
    const date = parseInteger(req.query.date, { name: 'date', min: 2000, max: 2100, required: true })
    const grade = parseInteger(req.query.grade, { name: 'grade', min: 1, max: 3 })
    const major = typeof req.query.major === 'string' && req.query.major.trim() ? req.query.major.trim() : undefined

    const resumes = await repoApi.getLibraryBook(authorization, { date, grade, major })
    if (resumes.length === 0) {
      throw new HttpError(404, '조건에 맞는 공개 이력서가 없습니다.')
    }

    const title = `${date}학년도 레주메북`
    const subtitle = [grade && `${grade}학년`, major, `${resumes.length}명`].filter(Boolean).join(' · ')
    const { html } = await renderBookDocument(resumes, { title, subtitle })
    const pdf = await pdfRenderer.render(html)

    sendPdf(res, pdf, `${fileNamePart(date, grade && `${grade}학년`, major)}_레주메북.pdf`)
  })

  app.get('/library/:studentId', async (req, res) => {
    const authorization = requireAuthorization(req)
    const studentId = parseInteger(req.params.studentId, { name: 'studentId', min: 1, required: true })

    const resume = await repoApi.getLibraryResume(authorization, studentId)
    const pdf = await pdfRenderer.render(await renderResumeDocument(resume))

    sendPdf(res, pdf, `${fileNamePart(resume.studentNumber, resume.name)}_이력서.pdf`)
  })

  app.use((req, res) => {
    res.status(404).json({ message: '존재하지 않는 경로입니다.' })
  })

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    if (error instanceof HttpError) {
      res.status(error.status).json({ message: error.message })
      return
    }

    console.error(error)
    res.status(500).json({ message: 'PDF 변환 중 오류가 발생했습니다.' })
  })

  return app
}

function requireAuthorization(req) {
  const authorization = req.get('authorization')
  if (!authorization || !/^Bearer \S+$/.test(authorization)) {
    throw new HttpError(401, '토큰이 필요합니다.')
  }
  return authorization
}

function parseInteger(raw, { name, min, max = Number.MAX_SAFE_INTEGER, required = false }) {
  if (raw === undefined || raw === '') {
    if (required) {
      throw new HttpError(400, `${name} 값이 필요합니다.`)
    }
    return undefined
  }

  const value = Number(raw)
  if (typeof raw !== 'string' || !/^\d+$/.test(raw) || value < min || value > max) {
    throw new HttpError(400, `${name} 값이 올바르지 않습니다.`)
  }
  return value
}

function fileNamePart(...parts) {
  return parts
    .filter((part) => part !== undefined && part !== null && part !== '' && part !== false)
    .join('_')
    .replace(/[\\/:*?"<>|\s]+/g, '_')
}

function sendPdf(res, pdf, fileName) {
  // 한글 파일명은 filename* 로, 구형 클라이언트용 filename 은 ASCII로만 넣는다.
  const asciiFallback = fileName.replace(/[^\x20-\x7e]/g, '_')

  res.set({
    'Content-Type': 'application/pdf',
    'Content-Length': String(pdf.length),
    'Content-Disposition': `inline; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    'Cache-Control': 'no-store',
  })
  res.end(Buffer.from(pdf))
}
