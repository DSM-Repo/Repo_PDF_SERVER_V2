import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { toResumeView } from '../src/api/repoApi.js'
import { isPrivateHost } from '../src/pdf/pdfRenderer.js'
import { renderInline, renderMarkdown } from '../src/render/markdown.js'
import {
  TOC_ROWS_PER_PAGE,
  buildBookIndex,
  readProjectImageSize,
  renderResumeDocument,
  resumePagesOf,
} from '../src/render/template.js'

describe('markdown', () => {
  it('프런트와 같은 줄 문법을 지원한다', () => {
    assert.equal(
      renderMarkdown('# 제목\n\n## 부제\n#### 작은 제목\n> 인용\n문단'),
      '<h1>제목</h1>\n<h2>부제</h2>\n<h4>작은 제목</h4>\n<blockquote>인용</blockquote>\n<p>문단</p>',
    )
  })

  it('##### 는 제목이 아니라 문단이다', () => {
    assert.equal(renderMarkdown('##### 다섯'), '<p>##### 다섯</p>')
  })

  it('줄 안 문법을 지원한다', () => {
    assert.equal(
      renderInline('**굵게** *기울임* <u>밑줄</u> [링크](https://a.com)'),
      '<strong>굵게</strong> <em>기울임</em> <u>밑줄</u> <a href="https://a.com/">링크</a>',
    )
  })

  it('HTML을 escape한다', () => {
    assert.equal(renderMarkdown('<script>alert(1)</script>'), '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>')
    assert.equal(renderInline('**<img src=x onerror=1>**'), '<strong>&lt;img src=x onerror=1&gt;</strong>')
  })

  it('위험한 링크는 글자로만 남긴다', () => {
    assert.equal(renderInline('[클릭](javascript:alert(1))'), '클릭)')
    assert.equal(renderInline('[클릭](javascript:alert)'), '클릭')
    assert.equal(renderInline('![사진](data:image/png;base64,xx)'), '사진')
  })

  it('링크 주소의 따옴표로 속성을 탈출할 수 없다', () => {
    assert.equal(renderInline('[a](https://a.com/"onmouseover="x)'), '<a href="https://a.com/%22onmouseover=%22x">a</a>')
  })

  it('이미지는 실제 이미지로 그린다', () => {
    assert.equal(renderInline('![사진](https://a.com/x.png)'), '<img class="md-image" src="https://a.com/x.png" alt="사진">')
  })

  it('에디터에서 정한 이미지 크기를 쪽 너비 비율대로 옮긴다', () => {
    assert.equal(
      renderInline('![사진](https://a.com/x.png){width=200 height=100} 뒤'),
      '<img class="md-image md-image-sized" src="https://a.com/x.png" alt="사진" ' +
        'style="width: calc(200 * 210mm / 551); height: calc(100 * 210mm / 551)"> 뒤',
    )
  })

  it('범위를 벗어난 크기 표기는 지우고 기본 크기로 그린다', () => {
    for (const size of ['{width=999 height=100}', '{width=10 height=100}', '{width=1;color:red height=100}', '{width=}']) {
      assert.equal(
        renderInline(`![사진](https://a.com/x.png)${size}`),
        '<img class="md-image" src="https://a.com/x.png" alt="사진">',
        size,
      )
    }
  })
})

describe('template', () => {
  const resume = (pageTypes) =>
    toResumeView({
      name: '홍길동',
      pages: pageTypes.map((type, index) => ({ index, type, content: '' })),
    })

  it('첫 장이 없으면 빈 첫 장을 끼운다', () => {
    assert.deepEqual(
      resumePagesOf(resume(['PROJECT'])).map((page) => page.type),
      ['PROFILE', 'PROJECT'],
    )
    assert.equal(resumePagesOf(resume([])).length, 1)
  })

  it('페이지는 index 순서로 정렬된다', () => {
    const view = toResumeView({
      pages: [
        { index: 2, type: 'FREE', content: 'c' },
        { index: 0, type: 'PROFILE', content: 'a' },
        { index: 1, type: 'PROJECT', content: 'b' },
      ],
    })
    assert.deepEqual(view.pages.map((page) => page.content), ['a', 'b', 'c'])
  })

  it('목차 쪽 번호는 표지·목차 다음부터 이력서 쪽 수만큼 늘어난다', () => {
    const index = buildBookIndex([resume(['PROFILE', 'PROJECT', 'FREE']), resume(['PROFILE']), resume(['PROJECT'])])
    assert.deepEqual(
      index.map((entry) => entry.pageNumber),
      [3, 6, 7],
    )
  })

  it('목차가 여러 쪽이면 그만큼 밀린다', () => {
    const resumes = Array.from({ length: TOC_ROWS_PER_PAGE + 1 }, () => resume(['PROFILE']))
    assert.equal(buildBookIndex(resumes)[0].pageNumber, 4)
  })

  it('이력서 값은 escape되어 들어간다', async () => {
    const html = await renderResumeDocument(
      toResumeView({ name: '<b>x</b>', introduce: '"><script>', skills: ['<i>'], pages: [] }),
    )
    assert.ok(!html.includes('<b>x</b>'))
    assert.ok(!html.includes('"><script>'))
    assert.ok(!html.includes('<li><i></li>'))
  })

  const projectDocument = (project, content = '') =>
    renderResumeDocument(
      toResumeView({ pages: [{ index: 0, type: 'PROFILE', content: '' }, { index: 1, type: 'PROJECT', project, content }] }),
    )

  it('프로젝트 기간의 Java Date 문자열은 날짜로 바꾼다', async () => {
    const html = await projectDocument({
      name: 'A',
      startDate: 'Mon Nov 03 00:00:00 GMT 2025',
      endDate: 'Fri Jun 5 00:00:00 KST 2026',
    })
    assert.match(html, /<p class="meta">2025\.11\.03 ~ 2026\.06\.05<\/p>/)
  })

  it('프로젝트 기간의 다른 값은 그대로 둔다', async () => {
    const html = await projectDocument({ name: 'A', startDate: '2025-03-01', endDate: '진행 중' })
    assert.match(html, /<p class="meta">2025\.03\.01 ~ 진행 중<\/p>/)
  })

  it('대표 이미지 크기 주석을 본문에서 떼어낸다', () => {
    assert.deepEqual(readProjectImageSize('<!-- repo:project-image-size=160x120 -->\n본문'), {
      content: '본문',
      imageSize: { width: 160, height: 120 },
    })
    assert.deepEqual(readProjectImageSize('<!-- repo:project-image-size=200x200 -->\n본문'), { content: '본문' })
    assert.deepEqual(readProjectImageSize('본문 <!-- repo:project-image-size=80x80 -->'), {
      content: '본문 <!-- repo:project-image-size=80x80 -->',
    })
  })

  it('대표 이미지 크기를 기본 크기 비율대로 그린다', async () => {
    const html = await projectDocument(
      { name: 'A', imageUrl: 'https://a.com/x.png' },
      '<!-- repo:project-image-size=160x120 -->\n# 본문',
    )
    assert.ok(!html.includes('repo:project-image-size'))
    assert.match(html, /class="sheet-header project-image-sized" style="--project-image-width: 176px; --project-image-height: 132px"/)
    assert.match(html, /<h1>본문<\/h1>/)
  })

  it('포트폴리오 URL이 있으면 QR을 그린다', async () => {
    const html = await renderResumeDocument(toResumeView({ portfolioUrl: 'https://github.com/DSM-Repo', pages: [] }))
    assert.match(html, /<a class="qr" href="https:\/\/github.com\/DSM-Repo"><svg/)
  })
})

describe('isPrivateHost', () => {
  it('내부 주소를 막는다', () => {
    for (const host of ['localhost', '127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.0.1', '169.254.169.254', '[::1]', 'api.internal']) {
      assert.equal(isPrivateHost(host), true, host)
    }
  })

  it('외부 주소는 통과시킨다', () => {
    for (const host of ['dsm-students.s3.ap-northeast-2.amazonaws.com', '8.8.8.8', '172.32.0.1', 'cdn.jsdelivr.net']) {
      assert.equal(isPrivateHost(host), false, host)
    }
  })
})
