/**
 * 이력서 본문 마크다운 → HTML.
 *
 * 프런트(Repo_FE_V2 ResumeBookSheet의 MarkdownContent)가 지원하는 문법만 똑같이 지원한다.
 * 에디터에서 보인 모양과 PDF 모양이 달라지면 안 되기 때문이다.
 *   - 줄 단위: # ~ ####, > 인용, 나머지는 문단
 *   - 줄 안: ![alt](url){width=W height=H}, [text](url), **굵게**, *기울임*, <u>밑줄</u>
 *
 * 학생이 쓴 값이 그대로 HTML에 들어가므로 모든 텍스트는 escape한다.
 * 이미지는 프런트 미리보기와 달리 PDF에서는 실제 이미지로 그린다.
 */

// 이미지 뒤의 {width=W height=H}는 프런트 에디터에서 정한 크기다. (프런트 shared/lib/resumeMarkdownImageSize.ts)
const INLINE_PATTERN =
  /(!\[([^\]]*)\]\(([^)]+)\)(?:\{width=[^{}\r\n]*\})?|\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|\*([^*]+)\*|<u>(.*?)<\/u>)/g

// 이미지 크기 범위. 프런트와 같고, 벗어나면 크기 없이 기본 크기로 그린다.
const MIN_IMAGE_SIZE = 24
const MAX_IMAGE_WIDTH = 512
const MAX_IMAGE_HEIGHT = 640

// 학생이 크기를 정하는 프런트 에디터 쪽의 너비(px). (ResumeEditorSheet --resume-book-sheet-width 기본값)
// 에디터 쪽에서 차지하던 비율 그대로 A4 쪽(210mm)에 옮긴다.
const EDITOR_SHEET_WIDTH_PX = 551

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => HTML_ESCAPES[char])
}

// http(s)와 mailto만 링크로 살린다. javascript: 같은 건 글자로만 남긴다.
export function toSafeHref(value, { allowMailto = true } = {}) {
  try {
    const url = new URL(String(value).trim())
    if (url.protocol === 'http:' || url.protocol === 'https:' || (allowMailto && url.protocol === 'mailto:')) {
      return url.href
    }
  } catch {
    // URL이 아니면 링크로 만들지 않는다.
  }
  return undefined
}

function toImageDimension(raw, maximum) {
  const value = /^\d+$/.test(raw) ? Number(raw) : NaN
  return Number.isInteger(value) && value >= MIN_IMAGE_SIZE && value <= maximum ? value : undefined
}

export function readImageSize(token) {
  const dimensions = /\{width=([^\s{}]+) height=([^\s{}]+)\}$/.exec(token)
  if (!dimensions) {
    return undefined
  }
  const width = toImageDimension(dimensions[1], MAX_IMAGE_WIDTH)
  const height = toImageDimension(dimensions[2], MAX_IMAGE_HEIGHT)
  return width !== undefined && height !== undefined ? { width, height } : undefined
}

function toSheetLength(px) {
  return `calc(${px} * 210mm / ${EDITOR_SHEET_WIDTH_PX})`
}

function toBlock(line) {
  const trimmed = line.trim()
  if (!trimmed) {
    return undefined
  }

  const heading = /^(#{1,4}) (.*)$/.exec(trimmed)
  if (heading) {
    return { kind: 'heading', level: heading[1].length, text: heading[2] }
  }
  if (trimmed.startsWith('> ')) {
    return { kind: 'quote', text: trimmed.slice(2) }
  }
  return { kind: 'paragraph', text: trimmed }
}

export function renderInline(value) {
  let html = ''
  let currentIndex = 0

  for (const match of value.matchAll(INLINE_PATTERN)) {
    html += escapeHtml(value.slice(currentIndex, match.index))

    const [matchText, , imageAlt, imageSrc, linkText, linkHref, boldText, italicText, underlineText] = match

    if (imageSrc !== undefined) {
      const src = toSafeHref(imageSrc, { allowMailto: false })
      const size = readImageSize(matchText)
      // 크기는 범위를 검사한 정수만 들어오므로 style에 그대로 넣어도 된다.
      const sizeAttributes = size
        ? ` style="width: ${toSheetLength(size.width)}; height: ${toSheetLength(size.height)}"`
        : ''
      html += src
        ? `<img class="${size ? 'md-image md-image-sized' : 'md-image'}" src="${escapeHtml(src)}" alt="${escapeHtml(imageAlt)}"${sizeAttributes}>`
        : escapeHtml(imageAlt)
    } else if (linkHref !== undefined) {
      const href = toSafeHref(linkHref)
      html += href ? `<a href="${escapeHtml(href)}">${escapeHtml(linkText)}</a>` : escapeHtml(linkText)
    } else if (boldText !== undefined) {
      html += `<strong>${escapeHtml(boldText)}</strong>`
    } else if (italicText !== undefined) {
      html += `<em>${escapeHtml(italicText)}</em>`
    } else if (underlineText !== undefined) {
      html += `<u>${escapeHtml(underlineText)}</u>`
    }

    currentIndex = match.index + matchText.length
  }

  return html + escapeHtml(value.slice(currentIndex))
}

export function renderMarkdown(value) {
  return String(value ?? '')
    .split('\n')
    .map(toBlock)
    .filter(Boolean)
    .map((block) => {
      const inner = renderInline(block.text)
      switch (block.kind) {
        case 'heading':
          return `<h${block.level}>${inner}</h${block.level}>`
        case 'quote':
          return `<blockquote>${inner}</blockquote>`
        default:
          return `<p>${inner}</p>`
      }
    })
    .join('\n')
}
