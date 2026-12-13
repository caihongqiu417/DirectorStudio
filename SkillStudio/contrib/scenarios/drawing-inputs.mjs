export const phrases = {
  field: '蓄力的时候就亮这块，蓄完让里面的人飞一点',
  shorter: '蓄力太久了',
  spin: '我想这么转',
  faster: '想要速度更快',
  sword: '这把再大点',
}

export const ellipse = (x, y, rx, ry) => Array.from({length:33}, (_, i) =>
  [x + rx * Math.cos(i * Math.PI / 16), y + ry * Math.sin(i * Math.PI / 16)])

export async function draw(page, points) {
  await page.mouse.move(...points[0])
  await page.mouse.down()
  try {
    for (const p of points.slice(1)) await page.mouse.move(...p)
  } finally { await page.mouse.up() }
}

export async function download(page, button, path) {
  const file = page.waitForEvent('download')
  await button.click()
  await (await file).saveAs(path)
}
