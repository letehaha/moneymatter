import { getDate, getMonth } from 'date-fns';

const DECEMBER = 11;
const JANUARY = 0;
const SEASON_START_DAY = 15;
const SEASON_END_DAY = 7;

/** Dec 15 to Jan 7 inclusive, in the viewer's local time. */
export const isHolidaySeason = ({ date }: { date: Date }): boolean => {
  const month = getMonth(date);
  const day = getDate(date);

  return (month === DECEMBER && day >= SEASON_START_DAY) || (month === JANUARY && day <= SEASON_END_DAY);
};
