import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { after, before, describe, it } from 'node:test'

import { createRepoApi } from '../src/api/repoApi.js'
import { createApp } from '../src/app.js'

const TOKEN = 'Bearer valid-token'

// Repo_BE_V2 응답 모양을 흉내 내는 가짜 백엔드
function libraryResume(studentId, { name, studentNumber, year }) {
  return {
    resumeId: `r${studentId}`,
    studentId,
    name,
    studentNumber,
    email: `${studentId}@dsm.hs.kr`,
    majorName: '백엔드',
    profileImageUrl: null,
    introduce: '소개',
    skills: ['Java'],
    portfolioUrl: null,
    date: 2026,
    year,
    cohort: 11,
    releasedAt: '2026-05-01T00:00:00',
    pages: [{ id: 'p1', index: 0, type: 'PROFILE', project: null, content: `# ${name}` }],
  }
}

const LIBRARY = {
  1: libraryResume(1, { name: '다학생', studentNumber: '2203', year: 2 }),
  2: libraryResume(2, { name: '가학생', studentNumber: '2101', year: 2 }),
  3: libraryResume(3, { name: '나학생', studentNumber: '3101', year: 3 }),
}

function startFakeBackend() {
  const requests = []
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost')
    requests.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), authorization: req.headers.authorization })

    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
    }

    if (req.headers.authorization !== TOKEN) {
      return send(401, { message: 'Unauthorized', status: 401, description: '인증이 필요합니다.' })
    }

    if (url.pathname === '/api/user') {
      return send(200, { name: '본인', classInfo: { grade: 2, classNumber: 4, number: 15, schoolNumber: '2415' } })
    }
    if (url.pathname === '/api/resume/abc123') {
      return send(200, { id: 'abc123', name: '본인', skills: [], pages: [{ index: 0, type: 'PROFILE', content: '내 활동' }] })
    }
    if (url.pathname.startsWith('/api/resume/')) {
      return send(404, { message: 'Not Found', status: 404, description: '이력서를 찾을 수 없습니다.' })
    }
    if (url.pathname === '/api/library/book') {
      // 실제 백엔드처럼 학년도·학년으로 거르고 학번순으로 준다.
      const grade = url.searchParams.get('grade')
      const book = Object.values(LIBRARY)
        .filter((resume) => url.searchParams.get('date') === String(resume.date))
        .filter((resume) => !grade || String(resume.year) === grade)
        .sort((a, b) => a.studentNumber.localeCompare(b.studentNumber))
      return send(200, book)
    }
    const libraryMatch = /^\/api\/library\/(\d+)$/.exec(url.pathname)
    if (libraryMatch) {
      const resume = LIBRARY[libraryMatch[1]]
      return resume ? send(200, resume) : send(404, { description: '공개된 이력서가 없습니다.' })
    }
    return send(500, { description: '예상하지 못한 요청' })
  })

  return new Promise((resolve) => {
    server.listen(0, () => resolve({ server, requests, url: `http://127.0.0.1:${server.address().port}/api` }))
  })
}

describe('PDF 서버 라우트', () => {
  let backend
  let app
  let baseUrl
  const rendered = []

  before(async () => {
    backend = await startFakeBackend()
    const repoApi = createRepoApi({ apiUrl: `${backend.url}/`, timeoutMs: 2_000 })
    const pdfRenderer = {
      render: async (html) => {
        rendered.push(html)
        return Buffer.from('%PDF-1.4 fake')
      },
    }
    app = createApp({ repoApi, pdfRenderer }).listen(0)
    await new Promise((resolve) => app.once('listening', resolve))
    baseUrl = `http://127.0.0.1:${app.address().port}`
  })

  after(() => {
    app.close()
    backend.server.close()
  })

  const get = (path, authorization = TOKEN) =>
    fetch(`${baseUrl}${path}`, { headers: authorization ? { authorization } : {} })

  it('헬스 체크', async () => {
    const response = await get('/health', null)
    assert.equal(response.status, 200)
  })

  it('토큰이 없으면 401', async () => {
    const response = await get('/library/1', null)
    assert.equal(response.status, 401)
    assert.deepEqual(await response.json(), { message: '토큰이 필요합니다.' })
  })

  it('백엔드가 거절한 토큰은 백엔드 메시지로 401', async () => {
    const response = await get('/library/1', 'Bearer wrong')
    assert.equal(response.status, 401)
    assert.deepEqual(await response.json(), { message: '인증이 필요합니다.' })
  })

  it('도서관 이력서 한 건을 PDF로 준다', async () => {
    const response = await get('/library/2')
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'application/pdf')
    assert.match(response.headers.get('content-disposition'), /filename\*=UTF-8''2101_%EA%B0%80%ED%95%99%EC%83%9D_/)
    assert.equal(await response.text(), '%PDF-1.4 fake')
    assert.match(rendered.at(-1), /가학생/)
  })

  it('없는 학생은 404', async () => {
    const response = await get('/library/99')
    assert.equal(response.status, 404)
  })

  it('studentId 형식이 틀리면 400', async () => {
    assert.equal((await get('/library/abc')).status, 400)
    assert.equal((await get('/library/0')).status, 400)
  })

  it('내 이력서는 마이페이지 학번과 합쳐서 그린다', async () => {
    const response = await get('/resume/abc123')
    assert.equal(response.status, 200)
    assert.match(rendered.at(-1), /2415/)
    assert.match(rendered.at(-1), /내 활동/)
  })

  it('남의 이력서 id면 백엔드처럼 404', async () => {
    assert.equal((await get('/resume/other')).status, 404)
  })

  it('레주메북: 백엔드 레주메북 API를 한 번만 부르고, 받은 순서대로 그린다', async () => {
    backend.requests.length = 0
    const response = await get('/library/book?date=2026&grade=2&major=백엔드')
    assert.equal(response.status, 200)

    assert.equal(backend.requests.length, 1)
    assert.equal(backend.requests[0].path, '/api/library/book')
    assert.deepEqual(backend.requests[0].query, { date: '2026', grade: '2', major: '백엔드' })

    const html = rendered.at(-1)
    assert.ok(html.indexOf('가학생') < html.indexOf('다학생'), '학번순')
    assert.ok(!html.includes('나학생'), '3학년은 빠져야 한다')
    assert.match(html, /2026학년도 레주메북/)
  })

  it('레주메북: date가 없으면 400, 대상이 없으면 404', async () => {
    assert.equal((await get('/library/book')).status, 400)
    assert.equal((await get('/library/book?date=2026&grade=1')).status, 404)
  })

  it('모든 백엔드 요청에 호출자 토큰을 그대로 넘긴다', () => {
    assert.ok(backend.requests.every((request) => request.authorization === TOKEN))
  })
})
