/**
 * The role of a side in a contract: it writes (puts into a queue, sends a request), reads or
 * both. The DIRECTION of the compatibility check depends on the role.
 */
export type ContractRole = 'writer' | 'reader' | 'both';
