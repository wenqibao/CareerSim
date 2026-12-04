<script setup>
defineProps({ name: { type: String, required: true } })

const paths = {
  home: 'M3 10l9-7 9 7v10H3z M9 20v-6h6v6',
  folder: 'M3 6h6l2 2h10v12H3z M3 11h18',
  ticket: 'M4 6h16v12H4z M8 10h8 M8 14h5',
  code: 'm8 6-5 6 5 6 M16 6l5 6-5 6 M14 4l-4 16',
  agents: 'M12 7v4 M6 17v-2h12v2 M12 11v4 M9 3h6v4H9z M3 17h6v4H3z M15 17h6v4h-6z',
  check: 'M9 5H5v16h14V5h-4 M9 3h6v4H9z M8 14l2.5 2.5L16 11',
  chart: 'M4 4v16h16 M8 16v-3 M12 16V9 M16 16V6',
  users: 'M14 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0z M4 20v-2c0-2 2-4 5-4h4c3 0 5 2 5 4v2 M17 6a3 3 0 0 1 0 6 M21 20v-2c0-1.5-.6-2.5-2-3.3',
  target: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0z M12 12h.01',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M12 7v5l3 2',
  settings: 'M5 6h14 M5 12h14 M5 18h14 M9 4v4 M15 10v4 M9 16v4',
  arrow: 'M4 12h15 M13 6l6 6-6 6',
  logout: 'M10 4H4v16h6 M9 12h12 M17 8l4 4-4 4',
  layers: 'm12 3 9 5-9 5-9-5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  spark: 'M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z',
}
</script>

<template>
  <svg aria-hidden="true" class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
    <path :d="paths[name] ?? paths.folder" />
  </svg>
</template>
