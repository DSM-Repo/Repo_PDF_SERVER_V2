/**
 * 넘치는 쪽을 그 쪽만 줄여 A4 한 쪽에 담는다.
 *
 * 이력서 한 쪽은 항상 PDF 한 쪽이다. (레주메북 목차 쪽 번호가 이걸 믿는다)
 * 그래서 넘치는 내용을 다음 쪽으로 넘기지 않고, 그 쪽에만 zoom을 걸어 글자·이미지를 함께 줄인다.
 * 쪽을 zoom만큼 키워 두고(210mm / zoom) 다시 줄이므로 겉 크기는 그대로 A4다.
 * minZoom까지 줄여도 넘치면 그만큼은 .sheet가 자른다.
 *
 * page.evaluate로 브라우저 안에서 실행된다. 바깥 변수나 import를 쓰면 안 된다.
 * 이미지와 글꼴을 다 불러온 뒤에 불러야 높이를 제대로 잰다.
 *
 * @returns {{ page: number, zoom: number, clipped: boolean }[]} 줄인 쪽 (1부터 센 쪽 번호)
 */
export function fitSheetsToPage({ minZoom = 0.5, steps = 8 } = {}) {
  const fitted = []

  for (const [position, sheet] of [...document.querySelectorAll('.sheet')].entries()) {
    const { width, height } = sheet.getBoundingClientRect()
    const paddingBottom = Number.parseFloat(getComputedStyle(sheet).paddingBottom) || 0

    // 내용 맨 아래가 아래 여백 위를 넘어선 길이(px). 0 이하면 들어간다.
    const overflow = (zoom) => {
      const box = sheet.getBoundingClientRect()
      let bottom = box.top
      for (const element of sheet.querySelectorAll('*')) {
        // 쪽 번호는 원래 아래 여백에 있고, 본문 칸은 flex로 쪽 끝까지 늘어나 있어 내용 높이가 아니다.
        if (element.closest('.page-number') || element.classList.contains('content-section')) {
          continue
        }
        const rect = element.getBoundingClientRect()
        if (rect.width > 0 && rect.height > 0) {
          bottom = Math.max(bottom, rect.bottom)
        }
      }
      return bottom - (box.bottom - paddingBottom * zoom) - 0.5
    }

    const apply = (zoom) => {
      sheet.style.zoom = String(zoom)
      sheet.style.width = `${width / zoom}px`
      // 반올림으로 쪽이 A4보다 조금이라도 커지면 빈 쪽이 생기므로 1px 덜어낸다.
      sheet.style.height = `${(height - 1) / zoom}px`
    }

    if (overflow(1) <= 0) {
      continue
    }

    apply(minZoom)
    if (overflow(minZoom) > 0) {
      fitted.push({ page: position + 1, zoom: minZoom, clipped: true })
      continue
    }

    // 들어가는 가장 큰 배율을 찾는다. low는 항상 들어가는 배율이다.
    let low = minZoom
    let high = 1
    for (let step = 0; step < steps; step += 1) {
      const middle = (low + high) / 2
      apply(middle)
      if (overflow(middle) <= 0) {
        low = middle
      } else {
        high = middle
      }
    }
    apply(low)
    fitted.push({ page: position + 1, zoom: Math.round(low * 100) / 100, clipped: false })
  }

  return fitted
}
