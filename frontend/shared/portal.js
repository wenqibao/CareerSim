import { inject } from 'vue'

export const portalKey = Symbol('portal')
export const usePortal = () => inject(portalKey)
