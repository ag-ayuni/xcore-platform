/** Put something into a list, or take it out when it is there. */
export const flip = <T>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
