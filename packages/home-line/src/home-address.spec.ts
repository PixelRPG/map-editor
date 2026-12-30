import { describe, expect, it } from '@gjsify/unit'

import { homeAddress, isHomeAddress } from './home-address.ts'

export default async () => {
  await describe('the address in the home network', async () => {
    await it('is one of those that homes give to their devices', async () => {
      const homes = ['192.168.178.61', '10.0.0.4', '172.16.0.9', '172.31.255.1']
      expect(homes.filter(isHomeAddress).join()).toBe(homes.join())
    })

    await it('is none on the internet, of a tunnel, of this device alone or no address at all', async () => {
      const others = ['8.8.8.8', '100.101.102.103', '127.0.0.1', '172.32.0.1', '169.254.1.2', '192.168.1', '10.example']
      expect(others.filter(isHomeAddress).join()).toBe('')
    })

    await it('is found, or there is none', async () => {
      const address = homeAddress()
      expect(address === null || isHomeAddress(address)).toBe(true)
    })
  })
}
