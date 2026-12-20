interface ListedSecurity {
  securityId: string;
  symbol: string | null;
  name: string | null;
}

/** Joins the first `max` securities into one label; `hiddenCount` is how many it leaves out. */
export const formatSecurityList = ({ securities, max }: { securities: ListedSecurity[]; max: number }) => ({
  label: securities
    .slice(0, max)
    .map(({ symbol, name, securityId }) => symbol ?? name ?? securityId)
    .join(', '),
  hiddenCount: Math.max(0, securities.length - max),
});
