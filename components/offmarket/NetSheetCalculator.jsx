'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import Disclaimer from '@/components/offmarket/Disclaimer';
import SourcesList from '@/components/offmarket/SourcesList';
import { computeNetSheet, dollars, defaultNetSheetInput } from '@/lib/offmarket/net-sheet';
import { computeRentVsSell, defaultRentVsSellInput } from '@/lib/offmarket/rent-vs-sell';
import { lookupRentEstimate, saveScenario, rentCastStatus } from '@/lib/offmarket';
import { useSession } from '@/context/SessionContext';
import { centsToInput, dollarsToCents, percentToRate } from '@/components/offmarket/money';
import Link from 'next/link';
import { useEffect } from 'react';

function Field({ id, label, hint, children }) {
  return (
    <div className='space-y-1.5'>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className='text-xs leading-relaxed text-muted-foreground'>{hint}</p> : null}
    </div>
  );
}

const emptyForm = () => ({
  salePrice: '',
  mortgagePayoff: '',
  commissionMode: 'none',
  commissionPercent: '',
  commissionFlat: '',
  sellerConcessions: '',
  titleFees: '',
  escrowFees: '',
  recordingCounty: 'St. Louis County',
  recordingPages: '1',
  recordingFees: '',
  stateCode: 'MO',
  transferTaxRate: '',
  transferTax: '',
  proratedTaxes: '',
  proratedHoa: '',
  repairs: '',
  otherClosingCosts: '',
  bridgePrincipal: '',
  bridgeAnnualPercent: '',
  bridgeTermDays: '',
  bridgeFees: '',
  purchasePrice: '',
  improvements: '',
  depreciationTaken: '',
  isPrincipalResidence: true,
  ownedMonths: '',
  usedMonths: '',
  spouseUsedMonths: '',
  filingStatus: 'single',
  usedExclusionInPriorTwoYears: false,
  longTermCapitalGainsPercent: '',
  applyNiit: false,
  stateTax: '',
  years: '5',
  monthlyRent: '',
  vacancyPercent: '',
  managementPercent: '',
  maintenanceAnnual: '',
  capexAnnual: '',
  insuranceAnnual: '',
  propertyTaxAnnual: '',
  otherAnnual: '',
  appreciationPercent: '',
  annualDebtService: '',
  depreciableBasis: '',
  landBasis: '',
  exitSection121Known: false,
  exitIsPrincipalResidence: false,
  exitOwnedMonths: '',
  exitUsedMonths: '',
  exitSpouseUsedMonths: '',
  exitFilingStatus: 'single',
  exitUsedExclusionInPriorTwoYears: false,
  rentStreet: '',
  rentCity: '',
  rentState: 'MO',
  rentZip: '',
  scenarioLabel: 'My sale estimate',
});

function toSheetInput(form) {
  const recordingOverride = dollarsToCents(form.recordingFees);
  const transferOverride = dollarsToCents(form.transferTax);
  return {
    ...defaultNetSheetInput(),
    salePriceCents: dollarsToCents(form.salePrice) ?? 0,
    mortgagePayoffCents: dollarsToCents(form.mortgagePayoff) ?? 0,
    commissionMode: form.commissionMode,
    commissionRate: percentToRate(form.commissionPercent) ?? 0,
    commissionFlatCents: dollarsToCents(form.commissionFlat) ?? 0,
    sellerConcessionsCents: dollarsToCents(form.sellerConcessions) ?? 0,
    titleFeesCents: dollarsToCents(form.titleFees),
    escrowFeesCents: dollarsToCents(form.escrowFees),
    recordingCounty: form.recordingCounty,
    recordingPages: Number(form.recordingPages) || 1,
    recordingFeesCents: recordingOverride,
    stateCode: form.stateCode || 'MO',
    transferTaxRate: percentToRate(form.transferTaxRate),
    transferTaxCents: transferOverride,
    proratedTaxesCents: dollarsToCents(form.proratedTaxes) ?? 0,
    proratedHoaCents: dollarsToCents(form.proratedHoa) ?? 0,
    repairsCents: dollarsToCents(form.repairs) ?? 0,
    otherClosingCostsCents: dollarsToCents(form.otherClosingCosts) ?? 0,
    bridgePrincipalCents: dollarsToCents(form.bridgePrincipal) ?? 0,
    bridgeAnnualRate: percentToRate(form.bridgeAnnualPercent) ?? 0,
    bridgeTermDays: Number(form.bridgeTermDays) || 0,
    bridgeFeesCents: dollarsToCents(form.bridgeFees) ?? 0,
    purchasePriceCents: dollarsToCents(form.purchasePrice) ?? 0,
    improvementsCents: dollarsToCents(form.improvements) ?? 0,
    depreciationTakenCents: dollarsToCents(form.depreciationTaken) ?? 0,
    isPrincipalResidence: Boolean(form.isPrincipalResidence),
    ownedMonths: Number(form.ownedMonths) || 0,
    usedMonths: Number(form.usedMonths) || 0,
    spouseUsedMonths: Number(form.spouseUsedMonths) || 0,
    filingStatus: form.filingStatus,
    usedExclusionInPriorTwoYears: Boolean(form.usedExclusionInPriorTwoYears),
    longTermCapitalGainsRate: percentToRate(form.longTermCapitalGainsPercent),
    applyNiit: Boolean(form.applyNiit),
    stateTaxCents: dollarsToCents(form.stateTax) ?? 0,
  };
}

function toRentInput(form) {
  return {
    ...defaultRentVsSellInput(),
    years: Number(form.years) || 5,
    monthlyRentCents: dollarsToCents(form.monthlyRent) ?? 0,
    vacancyRate: percentToRate(form.vacancyPercent) ?? 0,
    managementRate: percentToRate(form.managementPercent) ?? 0,
    maintenanceAnnualCents: dollarsToCents(form.maintenanceAnnual) ?? 0,
    capexAnnualCents: dollarsToCents(form.capexAnnual) ?? 0,
    insuranceAnnualCents: dollarsToCents(form.insuranceAnnual) ?? 0,
    propertyTaxAnnualCents: dollarsToCents(form.propertyTaxAnnual) ?? 0,
    otherAnnualCents: dollarsToCents(form.otherAnnual) ?? 0,
    appreciationRate: percentToRate(form.appreciationPercent) ?? 0,
    annualDebtServiceCents: dollarsToCents(form.annualDebtService) ?? 0,
    depreciableBasisCents: dollarsToCents(form.depreciableBasis) ?? 0,
    landBasisCents: dollarsToCents(form.landBasis) ?? 0,
    exitSection121: form.exitSection121Known
      ? {
          isPrincipalResidence: form.exitIsPrincipalResidence,
          ownedMonths: form.exitOwnedMonths === '' ? null : Number(form.exitOwnedMonths),
          usedMonths: form.exitUsedMonths === '' ? null : Number(form.exitUsedMonths),
          spouseUsedMonths: form.exitSpouseUsedMonths === '' ? null : Number(form.exitSpouseUsedMonths),
          filingStatus: form.exitFilingStatus,
          usedExclusionInPriorTwoYears: form.exitUsedExclusionInPriorTwoYears,
        }
      : null,
  };
}

export default function NetSheetCalculator() {
  const { session, openSignIn } = useSession();
  const [form, setForm] = useState(emptyForm);
  const [status, setStatus] = useState('');
  const [rentHint, setRentHint] = useState('');
  const [rentcastOn, setRentcastOn] = useState(false);

  useEffect(() => {
    rentCastStatus().then((result) => setRentcastOn(Boolean(result?.configured))).catch(() => setRentcastOn(false));
  }, []);

  const set = (key) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [key]: value }));
  };

  const sheetInput = useMemo(() => toSheetInput(form), [form]);
  const rentInput = useMemo(() => toRentInput(form), [form]);
  const sheet = useMemo(() => computeNetSheet(sheetInput), [sheetInput]);
  const projection = useMemo(() => computeRentVsSell(rentInput, sheetInput), [rentInput, sheetInput]);

  async function downloadPdf() {
    const [{ pdf }, { default: NetSheetPdf }] = await Promise.all([
      import('@react-pdf/renderer'),
      import('@/components/offmarket/NetSheetPdf'),
    ]);
    const blob = await pdf(
      <NetSheetPdf
        sheet={sheet}
        projection={projection}
        generatedAt={new Date().toLocaleString('en-US', { timeZone: 'America/Chicago' })}
      />
    ).toBlob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'timeless-carat-net-sheet-estimate.pdf';
    link.click();
    URL.revokeObjectURL(url);
  }

  async function onSave() {
    if (!session) {
      openSignIn();
      return;
    }
    setStatus('Saving…');
    try {
      await saveScenario({ label: form.scenarioLabel || 'My sale estimate', inputs: sheetInput, rent_inputs: rentInput });
      setStatus('Saved to your account.');
    } catch (error) {
      setStatus(error.message || 'Could not save the estimate.');
    }
  }

  async function onRentCast() {
    setRentHint('Looking up a cached or live RentCast estimate…');
    try {
      const result = await lookupRentEstimate({
        street: form.rentStreet,
        city: form.rentCity || 'St. Louis',
        state: form.rentState || 'MO',
        zipcode: form.rentZip,
      });
      if (result.status === 'ok' && result.estimate?.rentCents) {
        setForm((current) => ({ ...current, monthlyRent: centsToInput(result.estimate.rentCents) }));
        setRentHint(`${result.cached ? 'Cached' : 'Live'} RentCast estimate: ${dollars(result.estimate.rentCents)} per month. This is an estimate, not a guarantee of rent.${result.estimate.rentLowCents ? ` Range ${dollars(result.estimate.rentLowCents)}–${dollars(result.estimate.rentHighCents)}.` : ''}`);
      } else {
        setRentHint(result.message || 'No estimate is available. Enter a monthly rent yourself.');
      }
    } catch (error) {
      setRentHint(error.message || 'The rent lookup failed. Enter a monthly rent yourself.');
    }
  }

  return (
    <div className='space-y-10'>
      <div className='flex flex-wrap items-end justify-between gap-4'>
        <div className='max-w-2xl'>
          <p className='text-xs font-semibold uppercase tracking-wider text-primary'>Seller tools</p>
          <h1 className='mt-2 font-display text-4xl font-bold tracking-tight'>Net-sheet and walk-away proceeds</h1>
          <p className='mt-3 text-pretty leading-relaxed text-muted-foreground'>
            See what you would pocket after the mortgage, commission, closing costs, taxes, and (if you use one) a
            bridge loan. Then compare selling now with keeping the home as a rental. Every default is cited and every
            assumption is yours to edit.
          </p>
        </div>
        <div className='flex flex-wrap gap-2'>
          <Button type='button' variant='outline' onClick={downloadPdf}>Download PDF</Button>
          <Button type='button' onClick={onSave}>{session ? 'Save estimate' : 'Sign in to save'}</Button>
        </div>
      </div>

      <div className='grid min-w-0 grid-cols-1 gap-5 rounded-2xl border border-border/80 bg-card/80 p-5 md:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0'>
        <div className='col-span-full flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3'>
          <div>
            <p className='text-[11px] font-semibold uppercase tracking-[0.22em] text-primary'>Interactive Modeling</p>
            <h2 className='font-display text-lg font-semibold'>Quick Scenario Sliders</h2>
          </div>
          <div className='rounded-full border border-primary/40 bg-primary/10 px-3.5 py-1 text-xs font-semibold tabular-nums text-primary'>
            Est. Net Proceeds: {dollars(sheet?.netProceedsCents ?? 0)}
          </div>
        </div>

        <label className='flex flex-col gap-2'>
          <span className='flex items-center justify-between text-xs font-medium text-muted-foreground'>
            <span>Sale Price</span>
            <span className='font-display font-semibold tabular-nums text-foreground'>
              ${Number(form.salePrice || 350000).toLocaleString()}
            </span>
          </span>
          <input
            type='range'
            min='100000'
            max='1500000'
            step='5000'
            value={Number(form.salePrice || 350000)}
            onChange={(e) => setForm((c) => ({ ...c, salePrice: e.target.value }))}
            className='h-1.5 w-full cursor-pointer appearance-none rounded-full bg-secondary accent-primary'
          />
        </label>

        <label className='flex flex-col gap-2'>
          <span className='flex items-center justify-between text-xs font-medium text-muted-foreground'>
            <span>Mortgage Payoff</span>
            <span className='font-display font-semibold tabular-nums text-foreground'>
              ${Number(form.mortgagePayoff || 0).toLocaleString()}
            </span>
          </span>
          <input
            type='range'
            min='0'
            max='1000000'
            step='5000'
            value={Number(form.mortgagePayoff || 0)}
            onChange={(e) => setForm((c) => ({ ...c, mortgagePayoff: e.target.value }))}
            className='h-1.5 w-full cursor-pointer appearance-none rounded-full bg-secondary accent-primary'
          />
        </label>

        <label className='flex flex-col gap-2'>
          <span className='flex items-center justify-between text-xs font-medium text-muted-foreground'>
            <span>Commission Rate</span>
            <span className='font-display font-semibold tabular-nums text-foreground'>
              {form.commissionMode === 'percent' ? `${Number(form.commissionPercent || 0).toFixed(1)}%` : '0.0% (FSBO)'}
            </span>
          </span>
          <input
            type='range'
            min='0'
            max='7'
            step='0.5'
            value={form.commissionMode === 'percent' ? Number(form.commissionPercent || 0) : 0}
            onChange={(e) => {
              const v = Number(e.target.value);
              setForm((c) => ({
                ...c,
                commissionMode: v > 0 ? 'percent' : 'none',
                commissionPercent: v > 0 ? String(v) : '',
              }));
            }}
            className='h-1.5 w-full cursor-pointer appearance-none rounded-full bg-secondary accent-primary'
          />
        </label>

        <label className='flex flex-col gap-2'>
          <span className='flex items-center justify-between text-xs font-medium text-muted-foreground'>
            <span>Monthly Rent (vs. Sell)</span>
            <span className='font-display font-semibold tabular-nums text-foreground'>
              ${Number(form.monthlyRent || 2200).toLocaleString()}/mo
            </span>
          </span>
          <input
            type='range'
            min='800'
            max='8000'
            step='50'
            value={Number(form.monthlyRent || 2200)}
            onChange={(e) => setForm((c) => ({ ...c, monthlyRent: e.target.value }))}
            className='h-1.5 w-full cursor-pointer appearance-none rounded-full bg-secondary accent-primary'
          />
        </label>
      </div>

      <Disclaimer />
      {status ? <p className='text-sm text-muted-foreground'>{status}</p> : null}

      <div className='grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]'>
        <form className='space-y-8' onSubmit={(event) => event.preventDefault()}>
          <section className='space-y-4 rounded-xl border border-border/70 bg-card p-5 shadow-sm'>
            <h2 className='font-display text-xl font-semibold'>Sale and payoff</h2>
            <div className='grid gap-4 sm:grid-cols-2'>
              <Field id='salePrice' label='Expected sale price ($)'>
                <Input id='salePrice' inputMode='decimal' value={form.salePrice} onChange={set('salePrice')} placeholder='325000' />
              </Field>
              <Field id='mortgagePayoff' label='Mortgage payoff ($)'>
                <Input id='mortgagePayoff' inputMode='decimal' value={form.mortgagePayoff} onChange={set('mortgagePayoff')} />
              </Field>
              <Field id='commissionMode' label='Commission' hint='There is no official standard rate. Choose 0% for a for-sale-by-owner sale, a percent, or a flat fee.'>
                <select id='commissionMode' className='flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm' value={form.commissionMode} onChange={set('commissionMode')}>
                  <option value='none'>None (FSBO / 0%)</option>
                  <option value='percent'>Percent of sale price</option>
                  <option value='flat'>Flat fee</option>
                </select>
              </Field>
              {form.commissionMode === 'percent' ? (
                <Field id='commissionPercent' label='Commission (%)'>
                  <Input id='commissionPercent' inputMode='decimal' value={form.commissionPercent} onChange={set('commissionPercent')} placeholder='2.5' />
                </Field>
              ) : null}
              {form.commissionMode === 'flat' ? (
                <Field id='commissionFlat' label='Flat commission ($)'>
                  <Input id='commissionFlat' inputMode='decimal' value={form.commissionFlat} onChange={set('commissionFlat')} />
                </Field>
              ) : null}
              <Field id='sellerConcessions' label='Seller concessions ($)'>
                <Input id='sellerConcessions' inputMode='decimal' value={form.sellerConcessions} onChange={set('sellerConcessions')} />
              </Field>
            </div>
          </section>

          <section className='space-y-4 rounded-xl border border-border/70 bg-card p-5 shadow-sm'>
            <h2 className='font-display text-xl font-semibold'>Closing costs</h2>
            <div className='grid gap-4 sm:grid-cols-2'>
              <Field id='titleFees' label='Title fees ($)' hint='No official statewide default. Enter the quote you receive.'>
                <Input id='titleFees' inputMode='decimal' value={form.titleFees} onChange={set('titleFees')} />
              </Field>
              <Field id='escrowFees' label='Escrow / closing-service fees ($)' hint='No official statewide default. Enter the quote you receive.'>
                <Input id='escrowFees' inputMode='decimal' value={form.escrowFees} onChange={set('escrowFees')} />
              </Field>
              <Field id='recordingCounty' label='Recording county' hint='Cited first-page fees: St. Louis County $26, St. Charles County $23, each plus $3 per additional page (official pages retrieved 30 November 2026). St. Louis City has no cited default here — enter the recorder’s fee.'>
                <select id='recordingCounty' className='flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm' value={form.recordingCounty} onChange={set('recordingCounty')}>
                  <option>St. Louis County</option>
                  <option>St. Charles County</option>
                  <option>St. Louis City</option>
                  <option>Other</option>
                </select>
              </Field>
              <Field id='recordingPages' label='Deed pages'>
                <Input id='recordingPages' inputMode='numeric' value={form.recordingPages} onChange={set('recordingPages')} />
              </Field>
              <Field id='recordingFees' label='Recording fees override ($)' hint='Leave blank to use the cited county default, when there is one.'>
                <Input id='recordingFees' inputMode='decimal' value={form.recordingFees} onChange={set('recordingFees')} />
              </Field>
              <Field id='stateCode' label='State' hint='Missouri transfer tax defaults to $0 (Missouri Constitution, Article X, Section 25, adopted 2 November 2010). Enter a rate or amount if you are selling in another state.'>
                <Input id='stateCode' value={form.stateCode} onChange={set('stateCode')} maxLength={2} />
              </Field>
              <Field id='transferTaxRate' label='Transfer tax rate (%)'>
                <Input id='transferTaxRate' inputMode='decimal' value={form.transferTaxRate} onChange={set('transferTaxRate')} placeholder={form.stateCode === 'MO' ? '0' : ''} />
              </Field>
              <Field id='transferTax' label='Transfer tax override ($)'>
                <Input id='transferTax' inputMode='decimal' value={form.transferTax} onChange={set('transferTax')} />
              </Field>
              <Field id='proratedTaxes' label='Prorated property taxes ($)'>
                <Input id='proratedTaxes' inputMode='decimal' value={form.proratedTaxes} onChange={set('proratedTaxes')} />
              </Field>
              <Field id='proratedHoa' label='Prorated HOA ($)'>
                <Input id='proratedHoa' inputMode='decimal' value={form.proratedHoa} onChange={set('proratedHoa')} />
              </Field>
              <Field id='repairs' label='Repairs / credits ($)'>
                <Input id='repairs' inputMode='decimal' value={form.repairs} onChange={set('repairs')} />
              </Field>
              <Field id='otherClosingCosts' label='Other closing costs ($)'>
                <Input id='otherClosingCosts' inputMode='decimal' value={form.otherClosingCosts} onChange={set('otherClosingCosts')} />
              </Field>
            </div>
          </section>

          <section className='space-y-4 rounded-xl border border-border/70 bg-card p-5 shadow-sm'>
            <h2 className='font-display text-xl font-semibold'>Bridge loan (optional)</h2>
            <div className='grid gap-4 sm:grid-cols-2'>
              <Field id='bridgePrincipal' label='Principal ($)'>
                <Input id='bridgePrincipal' inputMode='decimal' value={form.bridgePrincipal} onChange={set('bridgePrincipal')} />
              </Field>
              <Field id='bridgeAnnualPercent' label='Annual interest rate (%)' hint='No default. Enter the rate on your loan estimate.'>
                <Input id='bridgeAnnualPercent' inputMode='decimal' value={form.bridgeAnnualPercent} onChange={set('bridgeAnnualPercent')} />
              </Field>
              <Field id='bridgeTermDays' label='Term (days)'>
                <Input id='bridgeTermDays' inputMode='numeric' value={form.bridgeTermDays} onChange={set('bridgeTermDays')} />
              </Field>
              <Field id='bridgeFees' label='Fees ($)'>
                <Input id='bridgeFees' inputMode='decimal' value={form.bridgeFees} onChange={set('bridgeFees')} />
              </Field>
            </div>
          </section>

          <section className='space-y-4 rounded-xl border border-border/70 bg-card p-5 shadow-sm'>
            <h2 className='font-display text-xl font-semibold'>Capital gains and Section 121</h2>
            <p className='text-sm leading-relaxed text-muted-foreground'>
              The Section 121 exclusion is up to $250,000 ($500,000 if married filing jointly) when the ownership and
              use tests are met (26 U.S.C. § 121; IRS Publication 523 (2025)). Depreciation after 6 May 1997 is not
              eligible for the exclusion. Missouri state tax is left for you to enter — see the sources below.
            </p>
            <div className='grid gap-4 sm:grid-cols-2'>
              <Field id='purchasePrice' label='Original purchase price ($)'>
                <Input id='purchasePrice' inputMode='decimal' value={form.purchasePrice} onChange={set('purchasePrice')} />
              </Field>
              <Field id='improvements' label='Capital improvements ($)'>
                <Input id='improvements' inputMode='decimal' value={form.improvements} onChange={set('improvements')} />
              </Field>
              <Field id='depreciationTaken' label='Depreciation taken ($)' hint='Enter depreciation allowed or allowable, including years you skipped the deduction.'>
                <Input id='depreciationTaken' inputMode='decimal' value={form.depreciationTaken} onChange={set('depreciationTaken')} />
              </Field>
              <Field id='ownedMonths' label='Months owned in the last 5 years'>
                <Input id='ownedMonths' inputMode='numeric' value={form.ownedMonths} onChange={set('ownedMonths')} />
              </Field>
              <Field id='usedMonths' label='Months used as your main home in the last 5 years'>
                <Input id='usedMonths' inputMode='numeric' value={form.usedMonths} onChange={set('usedMonths')} />
              </Field>
              <Field id='filingStatus' label='Filing status'>
                <select id='filingStatus' className='flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm' value={form.filingStatus} onChange={set('filingStatus')}>
                  <option value='single'>Single (or not filing jointly)</option>
                  <option value='married_joint'>Married filing jointly</option>
                </select>
              </Field>
              {form.filingStatus === 'married_joint' ? (
                <Field id='spouseUsedMonths' label="Spouse's months of use in the last 5 years">
                  <Input id='spouseUsedMonths' inputMode='numeric' value={form.spouseUsedMonths} onChange={set('spouseUsedMonths')} />
                </Field>
              ) : null}
              <Field id='longTermCapitalGainsPercent' label='Long-term capital gains rate (%)' hint='IRS Topic 409 describes 0%, 15%, or 20% for 2025, depending on your income. Enter the rate that applies to you. Leave blank if you do not want a tax estimate.'>
                <Input id='longTermCapitalGainsPercent' inputMode='decimal' value={form.longTermCapitalGainsPercent} onChange={set('longTermCapitalGainsPercent')} placeholder='15' />
              </Field>
              <Field id='stateTax' label='State tax estimate ($)' hint='Do not assume $0 for Missouri. Confirm current Department of Revenue guidance for the year of sale.'>
                <Input id='stateTax' inputMode='decimal' value={form.stateTax} onChange={set('stateTax')} />
              </Field>
            </div>
            <label className='flex items-center gap-2 text-sm'>
              <input type='checkbox' checked={form.isPrincipalResidence} onChange={set('isPrincipalResidence')} />
              This is (or was) my principal residence
            </label>
            <label className='flex items-center gap-2 text-sm'>
              <input type='checkbox' checked={form.usedExclusionInPriorTwoYears} onChange={set('usedExclusionInPriorTwoYears')} />
              I used the Section 121 exclusion on another home in the prior two years
            </label>
            <label className='flex items-center gap-2 text-sm'>
              <input type='checkbox' checked={form.applyNiit} onChange={set('applyNiit')} />
              Apply the 3.8% net investment income tax (IRC § 1411; off by default)
            </label>
          </section>

          <section className='space-y-4 rounded-xl border border-border/70 bg-card p-5 shadow-sm'>
            <h2 className='font-display text-xl font-semibold'>Rent versus sell</h2>
            <p className='text-sm leading-relaxed text-muted-foreground'>
              Enter the rent and operating costs you expect. There are no invented vacancy or management defaults.
              Depreciation uses the 27.5-year straight-line residential rental recovery period (IRS Publication 946
              (2025)) as an estimate.
            </p>
            <label className='flex items-center gap-2 text-sm'>
              <input type='checkbox' checked={form.exitSection121Known} onChange={set('exitSection121Known')} />
              Enter separate Section 121 assumptions for the projected exit sale
            </label>
            {form.exitSection121Known ? (
              <div className='space-y-3 rounded-lg border border-border/70 p-4'>
                <p className='text-xs leading-relaxed text-muted-foreground'>
                  Use your expected residence and ownership history in the five years before the projected sale. If you
                  cannot determine these assumptions, leave this unchecked and projected after-tax proceeds will remain unknown.
                </p>
                <div className='grid gap-4 sm:grid-cols-2'>
                  <Field id='exitOwnedMonths' label='Months owned in the 5 years before sale'>
                    <Input id='exitOwnedMonths' inputMode='numeric' value={form.exitOwnedMonths} onChange={set('exitOwnedMonths')} />
                  </Field>
                  <Field id='exitUsedMonths' label='Months used as your main home before sale'>
                    <Input id='exitUsedMonths' inputMode='numeric' value={form.exitUsedMonths} onChange={set('exitUsedMonths')} />
                  </Field>
                  <Field id='exitFilingStatus' label='Filing status at projected sale'>
                    <select id='exitFilingStatus' className='flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm' value={form.exitFilingStatus} onChange={set('exitFilingStatus')}>
                      <option value='single'>Single (or not filing jointly)</option>
                      <option value='married_joint'>Married filing jointly</option>
                    </select>
                  </Field>
                  {form.exitFilingStatus === 'married_joint' ? (
                    <Field id='exitSpouseUsedMonths' label="Spouse's months of use before sale">
                      <Input id='exitSpouseUsedMonths' inputMode='numeric' value={form.exitSpouseUsedMonths} onChange={set('exitSpouseUsedMonths')} />
                    </Field>
                  ) : null}
                </div>
                <label className='flex items-center gap-2 text-sm'>
                  <input type='checkbox' checked={form.exitIsPrincipalResidence} onChange={set('exitIsPrincipalResidence')} />
                  The home is your principal residence at the projected sale
                </label>
                <label className='flex items-center gap-2 text-sm'>
                  <input type='checkbox' checked={form.exitUsedExclusionInPriorTwoYears} onChange={set('exitUsedExclusionInPriorTwoYears')} />
                  You or your spouse used the Section 121 exclusion in the two years before sale
                </label>
              </div>
            ) : null}
            <div className='grid gap-4 sm:grid-cols-2'>
              <Field id='years' label='Hold period (1–10 years)'>
                <Input id='years' inputMode='numeric' value={form.years} onChange={set('years')} />
              </Field>
              <Field id='monthlyRent' label='Monthly rent ($)'>
                <Input id='monthlyRent' inputMode='decimal' value={form.monthlyRent} onChange={set('monthlyRent')} />
              </Field>
              <Field id='rentStreet' label='Address for a rent estimate'>
                <Input id='rentStreet' value={form.rentStreet} onChange={set('rentStreet')} />
              </Field>
              <Field id='rentCity' label='City'>
                <Input id='rentCity' value={form.rentCity} onChange={set('rentCity')} placeholder='St. Louis' />
              </Field>
            </div>
            <div className='flex flex-wrap items-center gap-3'>
              <Button type='button' variant='outline' onClick={onRentCast} disabled={!rentcastOn && !form.rentStreet}>
                Look up RentCast estimate
              </Button>
              {!rentcastOn ? <p className='text-xs text-muted-foreground'>RentCast stays off until RENTCAST_API_KEY is set. You can still enter rent yourself.</p> : null}
            </div>
            {rentHint ? <p className='text-sm text-muted-foreground'>{rentHint}</p> : null}
            <div className='grid gap-4 sm:grid-cols-2'>
              <Field id='vacancyPercent' label='Vacancy (%)'>
                <Input id='vacancyPercent' inputMode='decimal' value={form.vacancyPercent} onChange={set('vacancyPercent')} />
              </Field>
              <Field id='managementPercent' label='Management (% of collected rent)'>
                <Input id='managementPercent' inputMode='decimal' value={form.managementPercent} onChange={set('managementPercent')} />
              </Field>
              <Field id='maintenanceAnnual' label='Maintenance per year ($)'>
                <Input id='maintenanceAnnual' inputMode='decimal' value={form.maintenanceAnnual} onChange={set('maintenanceAnnual')} />
              </Field>
              <Field id='capexAnnual' label='Capital reserves per year ($)'>
                <Input id='capexAnnual' inputMode='decimal' value={form.capexAnnual} onChange={set('capexAnnual')} />
              </Field>
              <Field id='insuranceAnnual' label='Insurance per year ($)'>
                <Input id='insuranceAnnual' inputMode='decimal' value={form.insuranceAnnual} onChange={set('insuranceAnnual')} />
              </Field>
              <Field id='propertyTaxAnnual' label='Property tax per year ($)'>
                <Input id='propertyTaxAnnual' inputMode='decimal' value={form.propertyTaxAnnual} onChange={set('propertyTaxAnnual')} />
              </Field>
              <Field id='appreciationPercent' label='Annual appreciation (%)' hint='Your assumption. May be negative.'>
                <Input id='appreciationPercent' inputMode='decimal' value={form.appreciationPercent} onChange={set('appreciationPercent')} />
              </Field>
              <Field id='annualDebtService' label='Annual mortgage payments if kept ($)'>
                <Input id='annualDebtService' inputMode='decimal' value={form.annualDebtService} onChange={set('annualDebtService')} />
              </Field>
              <Field id='depreciableBasis' label='Depreciable building basis ($)'>
                <Input id='depreciableBasis' inputMode='decimal' value={form.depreciableBasis} onChange={set('depreciableBasis')} />
              </Field>
            </div>
          </section>

          {session ? (
            <Field id='scenarioLabel' label='Name for a saved estimate'>
              <Input id='scenarioLabel' value={form.scenarioLabel} onChange={set('scenarioLabel')} />
            </Field>
          ) : null}
        </form>

        <aside className='space-y-6 lg:sticky lg:top-28 lg:self-start'>
          <div className='rounded-xl border border-border/70 bg-card p-5 shadow-sm'>
            <p className='text-xs font-semibold uppercase tracking-wider text-primary'>Estimate</p>
            <h2 className='mt-1 font-display text-2xl font-semibold'>Walk-away proceeds</h2>
            <p className='mt-4 text-3xl font-bold tabular-nums'>{dollars(sheet.walkAwayBeforeTaxCents)}</p>
            <p className='text-sm text-muted-foreground'>Before tax</p>
            <p className='mt-3 text-2xl font-semibold tabular-nums'>
              {sheet.walkAwayAfterTaxCents != null ? dollars(sheet.walkAwayAfterTaxCents) : '—'}
            </p>
            <p className='text-sm text-muted-foreground'>After estimated tax</p>
            <dl className='mt-5 space-y-2 text-sm'>
              {[
                ['Sale price', dollars(sheet.lines.salePriceCents)],
                ['Mortgage payoff', dollars(sheet.lines.mortgagePayoffCents)],
                ['Commission', dollars(sheet.lines.commissionCents)],
                ['Closing costs (incl. transfer tax and recording)', dollars(sheet.lines.sellingExpensesCents - sheet.lines.commissionCents - sheet.lines.bridgeTotalCents)],
                ['Bridge-loan cost', dollars(sheet.lines.bridgeTotalCents)],
                ['Section 121 exclusion', dollars(sheet.tax.excludedCents)],
                ['Unrecaptured § 1250 gain', dollars(sheet.tax.unrecaptured1250Cents)],
                ['Estimated tax', dollars(sheet.tax.estimatedTaxCents)],
              ].map(([label, value]) => (
                <div key={label} className='flex justify-between gap-4'>
                  <dt className='text-muted-foreground'>{label}</dt>
                  <dd className='tabular-nums'>{value}</dd>
                </div>
              ))}
            </dl>
            {sheet.missing.length ? (
              <p className='mt-4 text-xs leading-relaxed text-muted-foreground'>Still needed: {sheet.missing.join('; ')}.</p>
            ) : null}
          </div>
          <div className='rounded-xl border border-border/70 bg-card p-5 shadow-sm'>
            <h2 className='font-display text-xl font-semibold'>Keep as a rental</h2>
            <p className='mt-2 text-sm text-muted-foreground'>
              After {projection.years.at(-1)?.year} year(s), estimated cash from rent plus an eventual sale:
            </p>
            <p className='mt-3 text-2xl font-semibold tabular-nums'>{dollars(projection.comparison.keepThenSellBeforeTaxCents)}</p>
            <p className='text-sm text-muted-foreground'>Before tax</p>
            <p className='mt-2 text-xl font-semibold tabular-nums'>
              {projection.comparison.keepThenSellAfterTaxCents != null ? dollars(projection.comparison.keepThenSellAfterTaxCents) : '—'}
            </p>
            <p className='text-sm text-muted-foreground'>
              After estimated tax{projection.comparison.keepThenSellAfterTaxCents == null ? ' (exit-date Section 121 eligibility unknown)' : ''}
            </p>
          </div>
          <p className='text-sm'>
            Ready to list without an agent?{' '}
            <Link href='/off-market/new' className='font-medium text-primary underline-offset-2 hover:underline'>
              Post a FSBO or Make Me Move listing
            </Link>
            .
          </p>
        </aside>
      </div>
      <SourcesList />
    </div>
  );
}
