// 백엔드 없이 샘플 데이터로 PDF를 만들어 디자인을 확인하는 스크립트.
//   npm run sample  →  out/sample-resume.pdf, out/sample-book.pdf

import { mkdir, writeFile } from 'node:fs/promises'

import { toResumeView } from '../src/api/repoApi.js'
import { createPdfRenderer } from '../src/pdf/pdfRenderer.js'
import { renderBookDocument, renderResumeDocument } from '../src/render/template.js'

const sample = toResumeView({
  name: '김태균',
  studentNumber: '2415',
  majorName: '백엔드',
  email: 'repo@dsm.hs.kr',
  profileImageUrl: '',
  introduce: '문제를 끝까지 파고드는 백엔드 개발자입니다.\n팀이 더 빨리 움직일 수 있는 구조를 고민합니다.',
  skills: ['Java', 'Spring Boot', 'MongoDB', 'MySQL', 'Redis', 'Docker', 'AWS'],
  portfolioUrl: 'https://github.com/DSM-Repo',
  pages: [
    {
      index: 0,
      type: 'PROFILE',
      content: [
        '## 2025.03 ~ 2025.12',
        '**DSM 전공동아리** 백엔드 파트장',
        '> 동아리 서버 배포 파이프라인을 처음부터 구성했습니다.',
        '',
        '## 2024.10',
        '*교내 해커톤* 대상 — [발표 자료](https://github.com/DSM-Repo)',
        '<u>밑줄</u>과 <script>alert(1)</script> 같은 입력은 글자로만 보여야 합니다.',
      ].join('\n'),
    },
    {
      index: 1,
      type: 'PROJECT',
      project: {
        name: 'REPO V2',
        summary: '학생 이력서를 작성·피드백·공개하는 학교 레주메 플랫폼',
        startDate: '2026-03-02',
        endDate: '2026-09-26',
      },
      content: [
        '# 맡은 역할',
        '이력서 저장 구조(MongoDB)와 피드백 위치를 고정하는 페이지 id 정책을 설계했습니다.',
        '### 회고',
        '작성 중 데이터와 공개 데이터의 경계를 명확히 한 것이 가장 큰 배움이었습니다.',
      ].join('\n'),
    },
    { index: 2, type: 'FREE', content: '# 추가 페이지\n머리말 없이 본문만 있는 자유 페이지입니다.' },
  ],
})

const renderer = createPdfRenderer({
  timeoutMs: 60_000,
  maxConcurrent: 1,
  executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
})

try {
  await mkdir('out', { recursive: true })

  await writeFile('out/sample-resume.pdf', await renderer.render(await renderResumeDocument(sample)))

  const classmates = [
    sample,
    { ...sample, name: '이서연', studentNumber: '2401', majorName: '프론트엔드', pages: sample.pages.slice(0, 1) },
    { ...sample, name: '박지훈', studentNumber: '2402', majorName: '인공지능', portfolioUrl: '' },
  ]
  const { html, index } = await renderBookDocument(classmates, { title: '2026학년도 레주메북', subtitle: '2학년 · 3명' })
  await writeFile('out/sample-book.pdf', await renderer.render(html))

  console.log('out/sample-resume.pdf, out/sample-book.pdf 생성 완료')
  console.table(index)
} finally {
  await renderer.close()
}
