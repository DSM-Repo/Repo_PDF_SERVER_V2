import { HttpError } from '../errors.js'

const SEARCH_PAGE_SIZE = 100

// 백엔드가 준 상태 코드 중 호출자에게 그대로 넘겨도 되는 것들
const PASS_THROUGH_STATUSES = new Set([400, 401, 403, 404])

/**
 * Repo_BE_V2 호출 클라이언트.
 *
 * 이 서버는 따로 인증하지 않는다. 호출자가 보낸 Authorization 헤더를 그대로 백엔드에 넘기고,
 * 권한 판단은 백엔드가 한다. (Whopper-JR과 같은 방식)
 */
export function createRepoApi({ apiUrl, timeoutMs, fetchConcurrency }) {
  async function request(path, authorization, searchParams) {
    const url = new URL(path, apiUrl)
    for (const [key, value] of Object.entries(searchParams ?? {})) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value))
      }
    }

    let response
    try {
      response = await fetch(url, {
        headers: { authorization, accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      throw new HttpError(502, `백엔드 API에 연결하지 못했습니다. (${error.name})`)
    }

    if (!response.ok) {
      const message = await readErrorMessage(response)
      const status = PASS_THROUGH_STATUSES.has(response.status) ? response.status : 502
      throw new HttpError(status, message ?? `백엔드 API 요청이 실패했습니다. (${response.status})`)
    }

    return response.json()
  }

  // 학생 본인의 이력서. 학번은 이력서 응답에 없어서 마이페이지에서 가져온다.
  async function getMyResume(authorization, resumeId) {
    const [resume, me] = await Promise.all([
      request(`resume/${encodeURIComponent(resumeId)}`, authorization),
      request('user', authorization),
    ])

    return toResumeView({
      ...resume,
      studentNumber: me?.classInfo?.schoolNumber,
      profileImageUrl: resume.profileImageUrl ?? me?.profileImageUrl,
    })
  }

  // 도서관에 공개된 학생 이력서 한 건
  async function getLibraryResume(authorization, studentId) {
    const resume = await request(`library/${encodeURIComponent(studentId)}`, authorization)
    return toResumeView(resume)
  }

  /**
   * 레주메북용. 한 학년도에 공개된 이력서를 모두 가져온다.
   *
   * 백엔드에 "한 번에 전부" API가 없어서 검색 API로 학생 id를 모은 뒤 한 명씩 조회한다.
   * grade를 주면 공개 당시 학년(year)으로 한 번 더 거른다.
   */
  async function getLibraryBook(authorization, { date, grade, major }) {
    const studentIds = []
    for (let page = 0; ; page += 1) {
      const result = await request('library/search', authorization, {
        date,
        major,
        page,
        size: SEARCH_PAGE_SIZE,
      })
      const content = result?.content ?? []
      studentIds.push(...content.map((item) => item.studentId))

      if (content.length === 0 || studentIds.length >= (result.totalElements ?? 0)) {
        break
      }
    }

    const resumes = await mapWithConcurrency(studentIds, fetchConcurrency, async (studentId) => {
      try {
        return await request(`library/${encodeURIComponent(studentId)}`, authorization)
      } catch (error) {
        // 목록을 받은 뒤 그 사이 비공개로 바뀐 이력서는 빼고 계속 만든다.
        if (error instanceof HttpError && error.status === 404) {
          return null
        }
        throw error
      }
    })

    return resumes
      .filter(Boolean)
      .filter((resume) => grade === undefined || resume.year === grade)
      .map(toResumeView)
      .sort(compareByStudentNumber)
  }

  return { getMyResume, getLibraryResume, getLibraryBook }
}

async function readErrorMessage(response) {
  try {
    const body = await response.json()
    return body?.description || body?.message || undefined
  } catch {
    return undefined
  }
}

/**
 * 내 이력서 응답과 도서관 응답은 모양이 조금 달라서 렌더러가 쓰는 한 모양으로 맞춘다.
 */
export function toResumeView(resume) {
  const pages = Array.isArray(resume.pages) ? [...resume.pages] : []
  pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0))

  return {
    name: resume.name ?? '',
    studentNumber: resume.studentNumber ?? '',
    majorName: resume.majorName ?? '',
    email: resume.email ?? '',
    profileImageUrl: resume.profileImageUrl ?? '',
    introduce: resume.introduce ?? '',
    skills: Array.isArray(resume.skills) ? resume.skills : [],
    portfolioUrl: resume.portfolioUrl ?? '',
    pages: pages.map((page) => ({
      type: page.type ?? 'FREE',
      project: page.project ?? null,
      content: page.content ?? '',
    })),
  }
}

function compareByStudentNumber(a, b) {
  return a.studentNumber.localeCompare(b.studentNumber) || a.name.localeCompare(b.name, 'ko')
}

async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length)
  let next = 0

  async function worker() {
    while (next < items.length) {
      const index = next
      next += 1
      results[index] = await mapper(items[index])
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}
