<script setup>
import { ref, watch } from 'vue'

const props = defineProps({ dimensions: { type: Array, required: true } })
const canvas = ref(null)

function draw() {
  if (!canvas.value) return
  const context = canvas.value.getContext('2d')
  if (!context || props.dimensions.length < 3) return
  const dimensions = props.dimensions
  const centerX = 220
  const centerY = 164
  const radius = 105
  const point = (index, scale) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * index) / dimensions.length
    return [centerX + Math.cos(angle) * radius * scale, centerY + Math.sin(angle) * radius * scale]
  }
  function area(points) {
    context.beginPath()
    points.forEach(([x, y], index) => index ? context.lineTo(x, y) : context.moveTo(x, y))
    context.closePath()
  }

  context.clearRect(0, 0, 440, 328)
  context.lineWidth = 1
  context.strokeStyle = '#a8bbad'
  for (const scale of [.25, .5, .75, 1]) {
    area(dimensions.map((_, index) => point(index, scale)))
    context.stroke()
  }
  for (const [index, dimension] of dimensions.entries()) {
    const [axisX, axisY] = point(index, 1)
    const [x, y] = point(index, 1.18)
    context.beginPath()
    context.moveTo(centerX, centerY)
    context.lineTo(axisX, axisY)
    context.stroke()
    context.font = '600 13px "Microsoft YaHei UI", "PingFang SC", sans-serif'
    context.fillStyle = '#355748'
    context.textBaseline = 'middle'
    context.textAlign = Math.abs(x - centerX) < 4 ? 'center' : x > centerX ? 'left' : 'right'
    context.fillText(dimension.name, x, y, 100)
  }
  const values = dimensions.map((dimension, index) => point(index, Math.min(100, Math.max(0, dimension.score)) / 100))
  area(values)
  context.fillStyle = '#50876b50'
  context.fill()
  context.lineWidth = 2.5
  context.strokeStyle = '#245944'
  context.stroke()
  context.fillStyle = '#245944'
  for (const [x, y] of values) {
    context.beginPath()
    context.arc(x, y, 3.3, 0, 2 * Math.PI)
    context.fill()
  }
}

watch([canvas, () => props.dimensions], draw, { flush: 'post' })
</script>

<template>
  <figure class="radar-figure">
    <canvas ref="canvas" width="440" height="328" aria-label="能力得分雷达图，完整得分见相邻清单" role="img"></canvas>
    <figcaption>各维度以 100 分为满分</figcaption>
  </figure>
</template>
