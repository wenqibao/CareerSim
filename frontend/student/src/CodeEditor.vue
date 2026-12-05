<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api'
import 'monaco-editor/esm/vs/basic-languages/javascript/javascript.contribution'
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'

self.MonacoEnvironment = { getWorker: () => new EditorWorker() }

const props = defineProps({
  modelValue: { type: String, required: true },
  language: { type: String, required: true },
  readOnly: Boolean,
})
const emit = defineEmits(['update:modelValue'])
const container = ref(null)
let editor
let listener

onMounted(() => {
  editor = monaco.editor.create(container.value, {
    value: props.modelValue,
    language: props.language,
    readOnly: props.readOnly,
    accessibilitySupport: 'auto',
    ariaLabel: '源码编辑器',
    automaticLayout: true,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
  })
  listener = editor.onDidChangeModelContent(() => emit('update:modelValue', editor.getValue()))
})

watch(() => props.modelValue, value => {
  if (editor && editor.getValue() !== value) editor.setValue(value)
})
watch(() => props.readOnly, value => editor?.updateOptions({ readOnly: value }))
onBeforeUnmount(() => {
  listener?.dispose()
  const model = editor?.getModel()
  editor?.dispose()
  model?.dispose()
})
</script>

<template><div ref="container" class="monaco-container"></div></template>
