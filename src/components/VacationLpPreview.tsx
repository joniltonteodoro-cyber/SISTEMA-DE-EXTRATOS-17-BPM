import React from 'react';
import {
  calculatePendingLicensePremium,
  calculatePendingVacations,
  calculateServiceTime,
  formatQuinquenioEnjoymentLine,
} from '../lib/serviceTime';
import type {
  AverbacaoRecord,
  LicensePremiumQuinquenio,
  Militar,
  VacationRecord,
} from '../types/pmmt';

interface VacationLpPreviewProps {
  militar: Militar;
  vacations: VacationRecord[];
  quinquenios: LicensePremiumQuinquenio[];
  averbacoes: AverbacaoRecord[];
  headerLines: string[];
  divisionLabel: string;
  certificateCode?: string;
  referenceDate: string;
  unitLocation: string;
  locationDate: string;
  tercoNote: string;
  commanderName: string;
  commanderRank: string;
  commanderTitle: string;
  drafterName: string;
  drafterRank: string;
  drafterTitle: string;
  drafterUnitTag?: string;
}

function displaySituation(raw: string): string {
  const s = String(raw || '').trim().toUpperCase();
  if (!s || s === 'NADA_CONSTA' || s === 'NADA CONSTA') return 'Nada Consta';
  if (s === 'PENDENTE') return 'Não Gozada';
  if (s === 'PARCIAL') return 'Parcial';
  if (s === 'INTERROMPIDA') return 'Interrompida';
  if (s === 'GOZADA') return 'GOZADA';
  return raw;
}

export function VacationLpPreview({
  militar,
  vacations,
  quinquenios,
  averbacoes,
  headerLines,
  divisionLabel,
  certificateCode,
  referenceDate,
  unitLocation,
  locationDate,
  tercoNote,
  commanderName,
  commanderRank,
  commanderTitle,
  drafterName,
  drafterRank,
  drafterTitle,
  drafterUnitTag,
}: VacationLpPreviewProps) {
  const serviceTime = calculateServiceTime(militar.inclusionDate, referenceDate, averbacoes);
  const vacSummary = calculatePendingVacations(vacations);
  const lpSummary = calculatePendingLicensePremium(quinquenios);

  const vacBoldMatch = vacSummary.summaryText.match(
    /^(Consta que o referido militar )(deixou de gozar .+?)(, referente.*)$/
  );
  const lpBoldMatch = lpSummary.summaryText.match(
    /^(Consta que o referido militar )(deixou de gozar .+?)(, referente.*)$/
  );

  const drafterTagDisplay = drafterUnitTag?.trim()
    ? ` – ${drafterUnitTag.trim()}`
    : drafterTitle?.trim()
      ? ` – ${drafterTitle.trim()}`
      : '';

  return (
    <div
      className="bg-white border border-slate-300 shadow-sm mx-auto max-w-[794px] text-black p-8 sm:p-10 text-[13px] leading-[1.42]"
      style={{ fontFamily: "'Times New Roman', Times, serif" }}
    >
      {/* Centered Header */}
      <div className="text-center text-[13.5px] font-bold leading-snug mb-3">
        {headerLines
          .map((l) => l.trim())
          .filter(Boolean)
          .map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        {divisionLabel.trim() && <p className="mt-2">{divisionLabel.trim()}</p>}
      </div>

      {certificateCode?.trim() && (
        <p className="text-center text-[13.5px] font-bold underline mt-3 mb-4">
          {certificateCode.trim()}
        </p>
      )}

      {/* CERTIFICO Paragraph */}
      <p className="text-justify indent-9 mb-4">
        <strong>CERTIFICO</strong>, para os devidos fins e legais efeitos que de acordo com as
        pesquisas realizadas pelo {drafterRank} {drafterName}
        {drafterTagDisplay}, junto ao banco de dados da {divisionLabel || 'Divisão Administrativa'}{' '}
        (Sistema SGPM/Folhas de Alterações), onde consta que o{' '}
        <strong>
          {militar.rank.toUpperCase()} {militar.fullName.toUpperCase()}
        </strong>
        , portador do RG PM MT nº <strong>{militar.rgPm || 'Não informado'}</strong>, e matrícula
        funcional nº <strong>{militar.matricula?.trim() || 'Não informada'}</strong>, incluiu no
        estado efetivo da PMMT desde: {serviceTime.inclusionDateFormatted}, possui tempo de efetivo
        serviço até esta data. De <strong>{serviceTime.formattedTotal}</strong>
        {serviceTime.hasAverbacao
          ? ` (sendo ${serviceTime.formattedEffective} de efetivo serviço somados a ${serviceTime.formattedAverbado} de tempo averbado)`
          : ''}
        . Possui ainda as pendências abaixo especificado:
      </p>

      {/* 01. FÉRIAS REGULAMENTARES */}
      <p className="text-center font-bold mb-2">01. FÉRIAS REGULAMENTARES:</p>
      <p className="indent-9 mb-3">
        {vacBoldMatch ? (
          <>
            {vacBoldMatch[1]}
            <strong>{vacBoldMatch[2]}</strong>
            {vacBoldMatch[3]}
          </>
        ) : (
          vacSummary.summaryText
        )}
      </p>

      <table className="w-full border-collapse border border-black text-[12px] mb-5">
        <thead>
          <tr>
            <th colSpan={3} className="border border-black px-2 py-1.5 text-center font-bold">
              PERÍODO AQUISITIVO
            </th>
            <th className="border border-black px-2 py-1.5 text-center font-bold">SITUAÇÃO</th>
            <th className="border border-black px-2 py-1.5 text-center font-bold">
              BOLETIM DE PUBLICAÇÃO
            </th>
            <th className="border border-black px-2 py-1.5 text-center font-bold">A CONTAR DE</th>
          </tr>
        </thead>
        <tbody>
          {vacations.length === 0 ? (
            <tr>
              <td colSpan={6} className="border border-black px-2 py-2 text-center">
                Nenhum período aquisitivo de férias registrado.
              </td>
            </tr>
          ) : (
            vacations.map((v) => (
              <tr key={v.id} className="font-bold">
                <td className="border border-black px-2 py-1 text-center whitespace-nowrap">
                  {v.periodStart || '-'}
                </td>
                <td className="border border-black px-1.5 py-1 text-center">À</td>
                <td className="border border-black px-2 py-1 text-center whitespace-nowrap">
                  {v.periodEnd || '-'}
                </td>
                <td className="border border-black px-2 py-1 text-center">
                  {displaySituation(v.situation)}
                </td>
                <td className="border border-black px-2 py-1 text-center">
                  {v.bulletinNumber?.trim() || 'Nada Consta'}
                </td>
                <td className="border border-black px-2 py-1 text-center whitespace-nowrap">
                  {v.startDate?.trim() || 'Nada Consta'}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>

      {/* 02. LICENÇA PRÊMIO */}
      <p className="text-center font-bold mb-2">02. LICENÇA PRÊMIO:</p>
      <p className="indent-9 mb-3">
        {lpBoldMatch ? (
          <>
            {lpBoldMatch[1]}
            <strong>{lpBoldMatch[2]}</strong>
            {lpBoldMatch[3]}
          </>
        ) : (
          lpSummary.summaryText
        )}
      </p>

      <table className="w-full border-collapse border border-black text-[12px] mb-5">
        <thead>
          <tr>
            <th className="border border-black px-2 py-1.5 text-left font-bold w-[38%]">
              QÜINQÜÊNIO - CONCESSÃO
            </th>
            <th className="border border-black px-2 py-1.5 text-left font-bold w-[62%]">
              SITUAÇÃO - BOLETIM DE PUBLICAÇÃO
            </th>
          </tr>
        </thead>
        <tbody>
          {quinquenios.length === 0 ? (
            <tr>
              <td colSpan={2} className="border border-black px-2 py-2 text-center">
                Nenhum qüinqüênio de Licença Prêmio registrado.
              </td>
            </tr>
          ) : (
            quinquenios.map((q) => {
              const lines =
                q.enjoyments && q.enjoyments.length > 0
                  ? q.enjoyments.map((ej) => formatQuinquenioEnjoymentLine(ej))
                  : [q.concessionBulletin ? 'Não gozou até a presente data.' : 'Nada Consta.'];

              return (
                <tr key={q.id} className="font-bold align-top">
                  <td className="border border-black px-2 py-1.5">
                    <p>
                      Quinquênio de {q.periodStart} à {q.periodEnd}
                    </p>
                    <p>{q.concessionBulletin?.trim() || 'Concessão não informada'}</p>
                  </td>
                  <td className="border border-black px-2 py-1.5 space-y-1">
                    {lines.map((line, idx) => (
                      <p key={idx}>{line}</p>
                    ))}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>

      {/* 03. TERÇO CONSTITUCIONAL DE FÉRIAS */}
      <p className="text-center font-bold mb-1.5">03. TERÇO CONSTITUCIONAL DE FÉRIAS:</p>
      <p className="indent-9 mb-4">{tercoNote}</p>

      {/* 04. AVERBAÇÕES */}
      <p className="text-center font-bold mb-1.5">04. AVERBAÇÕES:</p>
      {averbacoes.length === 0 ? (
        <p className="indent-9 mb-5">Não possui tempo averbado.</p>
      ) : (
        <div className="mb-5 space-y-1">
          {averbacoes.map((av) => {
            const parts: string[] = [];
            if (av.years > 0) parts.push(`${av.years} ${av.years === 1 ? 'ano' : 'anos'}`);
            if (av.months > 0) parts.push(`${av.months} ${av.months === 1 ? 'mês' : 'meses'}`);
            if (av.days > 0) parts.push(`${av.days} ${av.days === 1 ? 'dia' : 'dias'}`);
            return (
              <p key={av.id} className="indent-9">
                <strong>
                  {av.origin ? `${av.origin} – ` : ''}
                  {av.description}:
                </strong>{' '}
                {parts.join(', ') || '0 dias'}
                {av.bulletinNumber ? ` (${av.bulletinNumber})` : ''}.
              </p>
            );
          })}
          <p className="indent-9 font-bold">
            Total averbado somado ao tempo de efetivo serviço: {serviceTime.formattedAverbado} (Total
            geral: {serviceTime.formattedTotal}).
          </p>
        </div>
      )}

      {/* Bottom 3-row framed signature box */}
      <table className="w-full border-collapse border border-black text-[12.5px]">
        <tbody>
          <tr>
            <td className="border border-black px-3 py-1.5 text-center">
              {unitLocation}, {locationDate}.
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-2">
              <p className="mb-3">Pesquisado e Digitado por:</p>
              <div className="text-center pb-1">
                <p className="font-bold">(Assinado Eletronicamente)</p>
                <p className="font-bold">
                  {drafterName} – {drafterRank}
                </p>
                <p>{drafterTitle || 'Auxiliar Administrativo'}</p>
              </div>
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-2">
              <p className="mb-3">Visto:</p>
              <div className="text-center pb-1">
                <p className="font-bold">(Assinado Eletronicamente)</p>
                <p className="font-bold">
                  {commanderName} – {commanderRank}
                </p>
                <p>{commanderTitle}</p>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
