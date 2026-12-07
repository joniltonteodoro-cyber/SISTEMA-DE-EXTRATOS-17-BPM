import { MONTH_NAMES_PT, type AverbacaoRecord, type LicensePremiumQuinquenio, type VacationRecord } from '../types/pmmt';

export interface DurationYMD {
  years: number;
  months: number;
  days: number;
}

export interface ServiceTimeBreakdown {
  inclusionDateFormatted: string;
  referenceDateFormatted: string;
  effective: DurationYMD;
  averbado: DurationYMD;
  total: DurationYMD;
  hasAverbacao: boolean;
  formattedEffective: string;
  formattedAverbado: string;
  formattedTotal: string;
}

const PT_MONTH_LOOKUP: Record<string, number> = {
  janeiro: 1,
  jan: 1,
  fevereiro: 2,
  fev: 2,
  marco: 3,
  março: 3,
  mar: 3,
  abril: 4,
  abr: 4,
  maio: 5,
  mai: 5,
  junho: 6,
  jun: 6,
  julho: 7,
  jul: 7,
  agosto: 8,
  ago: 8,
  setembro: 9,
  set: 9,
  outubro: 10,
  out: 10,
  novembro: 11,
  nov: 11,
  dezembro: 12,
  dez: 12,
};

export function parseBrDate(raw: string): Date | null {
  const s = String(raw || '').trim();
  if (!s) return null;

  const numericMatch = s.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\b/);
  if (numericMatch) {
    const day = Number(numericMatch[1]);
    const month = Number(numericMatch[2]);
    let year = Number(numericMatch[3]);
    if (year < 100) year += year >= 50 ? 1900 : 2000;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 1900) {
      return new Date(year, month - 1, day);
    }
  }

  const isoMatch = s.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return new Date(year, month - 1, day);
    }
  }

  const extMatch = s.match(
    /\b(\d{1,2})\s+de\s+([a-zçãõéêíóú]+)\s+de\s+(\d{4})\b/i
  );
  if (extMatch) {
    const day = Number(extMatch[1]);
    const month = PT_MONTH_LOOKUP[extMatch[2].toLowerCase()];
    const year = Number(extMatch[3]);
    if (month && day >= 1 && day <= 31 && year >= 1900) {
      return new Date(year, month - 1, day);
    }
  }

  return null;
}

export function formatDateDDMMYYYY(d: Date): string {
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatDatePtBrLong(d: Date): string {
  const dd = String(d.getDate()).padStart(2, '0');
  const monthName = MONTH_NAMES_PT[d.getMonth()] || '';
  return `${dd} de ${monthName} de ${d.getFullYear()}`;
}

export function diffCalendarYMD(startDate: Date, endDate: Date): DurationYMD {
  if (endDate.getTime() <= startDate.getTime()) {
    return { years: 0, months: 0, days: 0 };
  }

  let years = endDate.getFullYear() - startDate.getFullYear();
  let months = endDate.getMonth() - startDate.getMonth();
  let days = endDate.getDate() - startDate.getDate();

  if (days < 0) {
    months -= 1;
    const prevMonthLastDay = new Date(
      endDate.getFullYear(),
      endDate.getMonth(),
      0
    ).getDate();
    days += prevMonthLastDay;
  }

  if (months < 0) {
    years -= 1;
    months += 12;
  }

  return {
    years: Math.max(0, years),
    months: Math.max(0, months),
    days: Math.max(0, days),
  };
}

export function addDurationsYMD(a: DurationYMD, b: DurationYMD): DurationYMD {
  let days = (a.days || 0) + (b.days || 0);
  let months = (a.months || 0) + (b.months || 0) + Math.floor(days / 30);
  days = days % 30;
  const years = (a.years || 0) + (b.years || 0) + Math.floor(months / 12);
  months = months % 12;
  return { years, months, days };
}

export function formatDurationYMD(d: DurationYMD): string {
  return `${d.years} A - ${d.months} M - ${d.days} D`;
}

export function calculateServiceTime(
  inclusionDateStr: string,
  referenceDateInput: string | Date,
  averbacoes: Array<Pick<AverbacaoRecord, 'years' | 'months' | 'days'>>
): ServiceTimeBreakdown {
  const incDate = parseBrDate(inclusionDateStr);
  const refDate =
    referenceDateInput instanceof Date
      ? referenceDateInput
      : parseBrDate(referenceDateInput) || new Date();

  const effective = incDate ? diffCalendarYMD(incDate, refDate) : { years: 0, months: 0, days: 0 };

  let averbado: DurationYMD = { years: 0, months: 0, days: 0 };
  for (const av of averbacoes) {
    averbado = addDurationsYMD(averbado, {
      years: Math.max(0, Number(av.years) || 0),
      months: Math.max(0, Number(av.months) || 0),
      days: Math.max(0, Number(av.days) || 0),
    });
  }

  const total = addDurationsYMD(effective, averbado);
  const hasAverbacao = averbado.years > 0 || averbado.months > 0 || averbado.days > 0;

  return {
    inclusionDateFormatted: incDate ? formatDateDDMMYYYY(incDate) : inclusionDateStr || 'Não informado',
    referenceDateFormatted: formatDateDDMMYYYY(refDate),
    effective,
    averbado,
    total,
    hasAverbacao,
    formattedEffective: formatDurationYMD(effective),
    formattedAverbado: formatDurationYMD(averbado),
    formattedTotal: formatDurationYMD(total),
  };
}

export function numberToPtBrWords(n: number): string {
  const num = Math.max(0, Math.floor(n));
  const units = [
    'zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove',
    'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove',
  ];
  const tens = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
  const hundreds = [
    '', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos',
  ];

  if (num < 20) return units[num];
  if (num < 100) {
    const t = Math.floor(num / 10);
    const u = num % 10;
    return u === 0 ? tens[t] : `${tens[t]} e ${units[u]}`;
  }
  if (num === 100) return 'cem';
  if (num < 1000) {
    const h = Math.floor(num / 100);
    const rem = num % 100;
    return rem === 0 ? hundreds[h] : `${hundreds[h]} e ${numberToPtBrWords(rem)}`;
  }
  return String(num);
}

export function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

export function calculatePendingVacations(vacations: VacationRecord[]): {
  pendingCount: number;
  pendingDays: number;
  summaryText: string;
} {
  let pendingCount = 0;
  let pendingDays = 0;

  for (const v of vacations) {
    const sit = (v.situation || '').toUpperCase();
    const isEnjoyed = sit.includes('GOZADA') && !sit.includes('NÃO') && !sit.includes('NAO');
    if (isEnjoyed) {
      const rem = Math.max(0, (Number(v.daysTotal) || 30) - (Number(v.daysEnjoyed) || 30));
      if (rem > 0) {
        pendingDays += rem;
        pendingCount += 1;
      }
      continue;
    }
    if (sit.includes('PARCIAL')) {
      const rem = Math.max(0, (Number(v.daysTotal) || 30) - (Number(v.daysEnjoyed) || 0));
      pendingDays += rem;
      if (rem > 0) pendingCount += 1;
      continue;
    }
    // Nada Consta / PENDENTE / NÃO GOZADA / NÃO FRUÍDA
    pendingCount += 1;
    pendingDays += Number(v.daysTotal) || 30;
  }

  if (pendingCount === 0) {
    return {
      pendingCount: 0,
      pendingDays: 0,
      summaryText:
        'Consta que o referido militar não deixou de gozar Férias regulamentares referente aos períodos aquisitivos, conforme planilha abaixo especificado:',
    };
  }

  const monthsCount = Math.floor(pendingDays / 30);
  const remDays = pendingDays % 30;

  if (monthsCount > 0 && remDays === 0) {
    const word = numberToPtBrWords(monthsCount);
    const noun = monthsCount === 1 ? 'mês' : 'meses';
    return {
      pendingCount,
      pendingDays,
      summaryText: `Consta que o referido militar deixou de gozar ${pad2(monthsCount)} (${word}) ${noun} de Férias regulamentares, referente aos períodos aquisitivos, conforme planilha abaixo especificado:`,
    };
  }

  if (monthsCount > 0 && remDays > 0) {
    const mWord = numberToPtBrWords(monthsCount);
    const dWord = numberToPtBrWords(remDays);
    const mNoun = monthsCount === 1 ? 'mês' : 'meses';
    const dNoun = remDays === 1 ? 'dia' : 'dias';
    return {
      pendingCount,
      pendingDays,
      summaryText: `Consta que o referido militar deixou de gozar ${pad2(monthsCount)} (${mWord}) ${mNoun} e ${pad2(remDays)} (${dWord}) ${dNoun} de Férias regulamentares, referente aos períodos aquisitivos, conforme planilha abaixo especificado:`,
    };
  }

  const dWord = numberToPtBrWords(remDays);
  const dNoun = remDays === 1 ? 'dia' : 'dias';
  return {
    pendingCount,
    pendingDays,
    summaryText: `Consta que o referido militar deixou de gozar ${pad2(remDays)} (${dWord}) ${dNoun} de Férias regulamentares, referente aos períodos aquisitivos, conforme planilha abaixo especificado:`,
  };
}

export function calculatePendingLicensePremium(quinquenios: LicensePremiumQuinquenio[]): {
  totalGrantedDays: number;
  totalEnjoyedDays: number;
  pendingDays: number;
  pendingMonths: number;
  pendingRemDays: number;
  summaryText: string;
} {
  let totalGrantedDays = 0;
  let totalEnjoyedDays = 0;

  for (const q of quinquenios) {
    const granted = Number(q.grantedDays) || 90;
    const hasConcession = Boolean(String(q.concessionBulletin || '').trim()) || granted > 0;
    if (!hasConcession) continue;
    totalGrantedDays += granted;
    const enjoyed = (q.enjoyments || []).reduce((acc, item) => acc + (Number(item.days) || 0), 0);
    totalEnjoyedDays += enjoyed;
  }

  const pendingDays = Math.max(0, totalGrantedDays - totalEnjoyedDays);
  const pendingMonths = Math.floor(pendingDays / 30);
  const pendingRemDays = pendingDays % 30;

  if (quinquenios.length === 0) {
    return {
      totalGrantedDays: 0,
      totalEnjoyedDays: 0,
      pendingDays: 0,
      pendingMonths: 0,
      pendingRemDays: 0,
      summaryText:
        'Consta que o referido militar não possui períodos aquisitivos de Licença Prêmio concedidos até a presente data.',
    };
  }

  if (pendingDays === 0) {
    return {
      totalGrantedDays,
      totalEnjoyedDays,
      pendingDays: 0,
      pendingMonths: 0,
      pendingRemDays: 0,
      summaryText:
        'Consta que o referido militar não possui saldo pendente de Licença Prêmio concedida, referente aos períodos aquisitivos conforme planilha abaixo especificado:',
    };
  }

  const parts: string[] = [];
  if (pendingMonths > 0) {
    parts.push(`${pad2(pendingMonths)} (${numberToPtBrWords(pendingMonths)}) ${pendingMonths === 1 ? 'mês' : 'meses'}`);
  }
  if (pendingRemDays > 0) {
    parts.push(`${pad2(pendingRemDays)} (${numberToPtBrWords(pendingRemDays)}) ${pendingRemDays === 1 ? 'dia' : 'dias'}`);
  }

  return {
    totalGrantedDays,
    totalEnjoyedDays,
    pendingDays,
    pendingMonths,
    pendingRemDays,
    summaryText: `Consta que o referido militar deixou de gozar ${parts.join(' e ')} de Licença Prêmio concedidas, referente aos períodos aquisitivos conforme planilha abaixo especificado:`,
  };
}

export function formatQuinquenioEnjoymentLine(item: {
  days: number;
  bulletin: string;
  startDate: string;
  customText?: string;
}): string {
  if (item.customText?.trim()) return item.customText.trim();
  const daysNum = Math.max(0, Number(item.days) || 0);
  if (daysNum === 0 && !item.bulletin && !item.startDate) {
    return 'Nada Consta.';
  }
  const daysPart = `${pad2(daysNum)} (${numberToPtBrWords(daysNum)}) dias`;
  const biPart = item.bulletin?.trim() ? ` pelo ${item.bulletin.trim()}` : '';
  const startPart = item.startDate?.trim() ? `. A contar de ${item.startDate.trim()}.` : '.';
  return `Gozou ${daysPart}${biPart}${startPart}`;
}
