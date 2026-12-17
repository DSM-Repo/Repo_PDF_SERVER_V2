import { readFileSync } from 'node:fs'
import QRCode from 'qrcode'

import { escapeHtml, renderInline, renderMarkdown, toSafeHref } from './markdown.js'

const STYLESHEET = readFileSync(new URL('./resume.css', import.meta.url), 'utf8')
const PRETENDARD_CSS =
  'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css'

export const TOC_ROWS_PER_PAGE = 26

/**
 * 이력서 한 명 분량의 쪽 목록.
 *
 * 첫 장(PROFILE)에 이름·자기소개·기술스택이 붙는다.
 * 첫 장이 없는 이력서라도 머리말 정보는 보여야 하므로 빈 첫 장을 앞에 끼운다.
 */
export function resumePagesOf(resume) {
  const pages = resume.pages.length > 0 ? resume.pages : []
  if (pages.some((page) => page.type === 'PROFILE')) {
    return pages
  }
  return [{ type: 'PROFILE', project: null, content: '' }, ...pages]
}

export async function renderResumeDocument(resume) {
  const sheets = await renderResumeSheets(resume, { firstPageNumber: 1 })
  return renderDocument(`${resume.name} 이력서`, sheets.join('\n'))
}

/**
 * 레주메북: 표지 → 목차 → 학생별 이력서.
 *
 * 이력서 한 쪽은 항상 PDF 한 쪽이라(.sheet가 A4 고정 크기이고, 넘치는 쪽은 그 쪽만 줄인다)
 * 렌더링 전에 쪽 번호를 계산해 목차에 적을 수 있다.
 */
export async function renderBookDocument(resumes, { title, subtitle }) {
  const index = buildBookIndex(resumes)
  const tocPageCount = Math.max(1, Math.ceil(resumes.length / TOC_ROWS_PER_PAGE))

  const cover = `
<section class="sheet cover">
  <p class="cover-brand">REPO</p>
  <h1 class="cover-title">${escapeHtml(title)}</h1>
  ${subtitle ? `<p class="cover-subtitle">${escapeHtml(subtitle)}</p>` : ''}
</section>`

  const tocSheets = []
  for (let tocPage = 0; tocPage < tocPageCount; tocPage += 1) {
    const rows = index.slice(tocPage * TOC_ROWS_PER_PAGE, (tocPage + 1) * TOC_ROWS_PER_PAGE)
    tocSheets.push(`
<section class="sheet">
  ${tocPage === 0 ? '<h2 class="toc-title">목차</h2>' : ''}
  <table class="toc">
    <thead><tr><th>학번</th><th>이름</th><th>전공</th><th class="num">쪽</th></tr></thead>
    <tbody>
      ${rows
        .map(
          (row) => `<tr>
        <td>${escapeHtml(row.studentNumber)}</td>
        <td>${escapeHtml(row.name)}</td>
        <td>${escapeHtml(row.majorName)}</td>
        <td class="num">${row.pageNumber}</td>
      </tr>`,
        )
        .join('')}
    </tbody>
  </table>
  <span class="page-number">${2 + tocPage}</span>
</section>`)
  }

  const resumeSheets = []
  for (const [position, resume] of resumes.entries()) {
    resumeSheets.push(...(await renderResumeSheets(resume, { firstPageNumber: index[position].pageNumber })))
  }

  return {
    html: renderDocument(title, [cover, ...tocSheets, ...resumeSheets].join('\n')),
    index,
  }
}

// 표지 1쪽 + 목차 n쪽 다음부터 학생별 이력서가 이어진다.
export function buildBookIndex(resumes) {
  const tocPageCount = Math.max(1, Math.ceil(resumes.length / TOC_ROWS_PER_PAGE))
  let pageNumber = 1 + tocPageCount + 1

  return resumes.map((resume) => {
    const entry = {
      name: resume.name,
      studentNumber: resume.studentNumber,
      majorName: resume.majorName,
      pageNumber,
    }
    pageNumber += resumePagesOf(resume).length
    return entry
  })
}

async function renderResumeSheets(resume, { firstPageNumber }) {
  const pages = resumePagesOf(resume)
  const sheets = []

  for (const [offset, page] of pages.entries()) {
    const pageNumber = firstPageNumber + offset
    switch (page.type) {
      case 'PROFILE':
        sheets.push(await renderProfileSheet(resume, page, pageNumber))
        break
      case 'PROJECT':
        sheets.push(renderProjectSheet(page, pageNumber))
        break
      default:
        sheets.push(renderFreeSheet(page, pageNumber))
    }
  }

  return sheets
}

async function renderProfileSheet(resume, page, pageNumber) {
  const meta = [resume.studentNumber, resume.email].filter(Boolean).map(escapeHtml).join(' | ')
  const skills = resume.skills.filter((skill) => skill && skill.trim())

  return `
<section class="sheet sheet-profile">
  <header class="sheet-header">
    ${renderImage(resume.profileImageUrl, 'avatar', resume.name.slice(0, 1))}
    <div class="identity">
      <div class="name-row">
        <h1 class="name">${escapeHtml(resume.name)}</h1>
        ${resume.majorName ? `<span class="major">${escapeHtml(resume.majorName)}</span>` : ''}
      </div>
      ${meta ? `<p class="meta">${meta}</p>` : ''}
    </div>
    ${await renderPortfolioQr(resume.portfolioUrl)}
  </header>

  ${resume.introduce.trim() ? `<section class="intro-box">${escapeHtml(resume.introduce.trim())}</section>` : ''}

  ${
    skills.length > 0
      ? `<section class="section">
    <h2 class="section-title">기술스택</h2>
    <ul class="skill-list">${skills.map((skill) => `<li>${escapeHtml(skill)}</li>`).join('')}</ul>
  </section>`
      : ''
  }

  <section class="content-section">
    <h2 class="section-title">활동</h2>
    <div class="markdown">${renderMarkdown(page.content)}</div>
  </section>
  <span class="page-number">${pageNumber}</span>
</section>`
}

// 프런트는 프로젝트 대표 이미지 크기를 본문 맨 앞 주석으로 저장한다. (프런트 shared/lib/projectImageSize.ts)
const PROJECT_IMAGE_SIZE_PATTERN = /^<!-- repo:project-image-size=([^\r\n]*?) -->(?:\r?\n)?/
const MIN_PROJECT_IMAGE_SIZE = 40
const MAX_PROJECT_IMAGE_SIZE = 160
// PDF 대표 이미지 기본 크기(88px)가 프런트 기본 크기(80px)에 대응한다. 정한 크기도 같은 비율로 옮긴다.
function toPdfProjectImagePx(frontPx) {
  return Math.round((frontPx * 88) / 80)
}

// 본문에서 크기 주석을 떼어내고, 올바른 크기면 함께 돌려준다.
export function readProjectImageSize(content) {
  const metadata = PROJECT_IMAGE_SIZE_PATTERN.exec(content)
  if (!metadata) {
    return { content }
  }

  const dimensions = /^(\d{2,3})x(\d{2,3})$/.exec(metadata[1])
  const imageSize = dimensions ? { width: Number(dimensions[1]), height: Number(dimensions[2]) } : undefined
  const valid =
    imageSize &&
    [imageSize.width, imageSize.height].every((value) => value >= MIN_PROJECT_IMAGE_SIZE && value <= MAX_PROJECT_IMAGE_SIZE)

  return {
    content: content.slice(metadata[0].length),
    ...(valid ? { imageSize } : {}),
  }
}

function renderProjectSheet(page, pageNumber) {
  const project = page.project ?? {}
  const period = [project.startDate, project.endDate].filter(Boolean).map(formatDate).join(' ~ ')
  const { content, imageSize } = readProjectImageSize(page.content)
  // 크기는 범위를 검사한 정수만 들어오므로 style에 그대로 넣어도 된다.
  const headerStyle = imageSize
    ? ` style="--project-image-width: ${toPdfProjectImagePx(imageSize.width)}px; --project-image-height: ${toPdfProjectImagePx(imageSize.height)}px"`
    : ''

  return `
<section class="sheet sheet-project">
  <header class="sheet-header${imageSize ? ' project-image-sized' : ''}"${headerStyle}>
    ${renderImage(project.imageUrl, 'project-image', '')}
    <div class="identity">
      <h1 class="project-title">${escapeHtml(project.name || '프로젝트')}</h1>
      ${period ? `<p class="meta">${escapeHtml(period)}</p>` : ''}
    </div>
  </header>

  ${project.summary?.trim() ? `<section class="intro-box">${renderInline(project.summary.trim())}</section>` : ''}

  <section class="content-section">
    <div class="markdown">${renderMarkdown(content)}</div>
  </section>
  <span class="page-number">${pageNumber}</span>
</section>`
}

function renderFreeSheet(page, pageNumber) {
  return `
<section class="sheet sheet-free">
  <section class="content-section">
    <div class="markdown">${renderMarkdown(page.content)}</div>
  </section>
  <span class="page-number">${pageNumber}</span>
</section>`
}

function renderImage(url, className, fallbackText) {
  const src = url ? toSafeHref(url, { allowMailto: false }) : undefined
  if (src) {
    return `<img class="${className}" src="${escapeHtml(src)}" alt="">`
  }
  return `<div class="${className} ${className}-placeholder">${escapeHtml(fallbackText)}</div>`
}

// 포트폴리오 링크는 종이에서도 따라갈 수 있게 QR로 찍는다.
async function renderPortfolioQr(portfolioUrl) {
  const href = portfolioUrl ? toSafeHref(portfolioUrl, { allowMailto: false }) : undefined
  if (!href) {
    return ''
  }

  const svg = await QRCode.toString(href, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' })
  return `<a class="qr" href="${escapeHtml(href)}">${svg}<span>Portfolio</span></a>`
}

const JAVA_DATE_MONTHS = {
  Jan: '01',
  Feb: '02',
  Mar: '03',
  Apr: '04',
  May: '05',
  Jun: '06',
  Jul: '07',
  Aug: '08',
  Sep: '09',
  Oct: '10',
  Nov: '11',
  Dec: '12',
}
const JAVA_DATE_PATTERN = /^[A-Z][a-z]{2} ([A-Z][a-z]{2}) (\d{1,2}) \d{2}:\d{2}:\d{2} [A-Z]{2,5} (\d{4})$/

// 기간은 학생이 적은 문자열이다. LocalDate(2025-03-01) → 2025.03.01
// 옛 데이터에는 Java Date.toString() 값("Mon Nov 03 00:00:00 GMT 2025")이 그대로 남아 있어 2025.11.03으로 바꾼다.
function formatDate(value) {
  const text = String(value).trim()
  const javaDate = JAVA_DATE_PATTERN.exec(text)
  if (javaDate && JAVA_DATE_MONTHS[javaDate[1]]) {
    return `${javaDate[3]}.${JAVA_DATE_MONTHS[javaDate[1]]}.${javaDate[2].padStart(2, '0')}`
  }
  return text.replaceAll('-', '.')
}

function renderDocument(title, body) {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="${PRETENDARD_CSS}">
<style>${STYLESHEET}</style>
</head>
<body>
${body}
</body>
</html>`
}
