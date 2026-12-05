export interface ReportDateRange {
  startDate: string;
  endDate: string;
}

const parseYearMonth = (value: string) => {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);
  if (!match) throw new RangeError(`Invalid report month: ${value}`);

  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 1) throw new RangeError(`Invalid report month: ${value}`);
  return { year, month };
};

const daysInMonth = (year: number, month: number) => {
  if (month === 2) {
    const isLeapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return isLeapYear ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
};

/** Create date-only API boundaries without converting local midnight to UTC. */
export const getReportPeriodDateRange = (value: string): ReportDateRange => {
  const [startValue, endValue = startValue] = value.split("..");
  parseYearMonth(startValue);
  const end = parseYearMonth(endValue);

  return {
    startDate: `${startValue}-01`,
    endDate: `${endValue}-${String(daysInMonth(end.year, end.month)).padStart(2, "0")}`,
  };
};
