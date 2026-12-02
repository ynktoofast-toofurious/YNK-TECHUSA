import { createContext, useContext } from 'react'

export const IdentityContext = createContext(null)

export function useIdentity() {
  const identity = useContext(IdentityContext)
  if (!identity) throw new Error('Google identity requires IdentityProvider.')
  return identity
}
