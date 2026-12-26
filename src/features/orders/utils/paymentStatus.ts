/** The backend writes PAID for collected money; SUCCESS still appears on older transactions. Always check through this. */
export const isPaidStatus = (status?: string | null): boolean => status === 'PAID' || status === 'SUCCESS';
