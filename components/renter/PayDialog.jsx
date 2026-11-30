'use client';

import { Field, money, monthLabel } from '@/components/admin/primitives';
import StripeCheckout from '@/components/renter/StripeCheckout';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { refreshDb } from '@/hooks/use-data';
import { useAdminAction } from '@/hooks/use-admin';
import { usePaymentConfig } from '@/hooks/use-renter';
import { toCents } from '@/lib/admin';
import { getCheckoutResult, postJson } from '@/lib/payments-client';
import { recordRenterPayment } from '@/lib/renter';
import { cn } from '@/lib/utils';
import { Building, CheckCircle2, Clock, CreditCard, Loader2 } from 'lucide-react';
import { useState } from 'react';

const METHOD_LABELS = { card: 'Card', us_bank_account: 'Bank account (ACH)' };

/**
 * Live: the server prices the payment from the rent charge in the database and opens Stripe's embedded
 * Checkout, which offers card and US bank account (ACH) as enabled in the Stripe Dashboard. The payment is
 * recorded from Stripe's own data (webhook + session check), never from this dialog.
 * Demo: no money moves; a clearly labelled demo payment is written to the in-browser database.
 */
export default function PayDialog({ charge, onClose }) {
  const { data: config } = usePaymentConfig();
  const { run } = useAdminAction();
  const [amountText, setAmountText] = useState((charge.balance_cents / 100).toFixed(2));
  const [step, setStep] = useState('choose');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [checkout, setCheckout] = useState(null);
  const [receipt, setReceipt] = useState(null);

  const demo = Boolean(config?.demo);
  const simulated = Boolean(config?.simulated);
  const testMode = Boolean(config?.testMode);
  const online = Boolean(config?.online);
  const locked = step === 'confirming' || busy;

  function readAmount() {
    const cents = toCents(amountText);
    if (!Number.isInteger(cents) || cents < 100) {
      setError('Enter an amount of at least $1.00');
      return null;
    }
    if (cents > charge.balance_cents) {
      setError(`You owe ${money(charge.balance_cents, { precise: true })} on this charge`);
      return null;
    }
    return cents;
  }

  async function start(event) {
    event.preventDefault();
    const cents = readAmount();
    if (cents === null) return;
    setBusy(true);
    setError('');
    try {
      if (demo) {
        const saved = await run(() =>
          recordRenterPayment({ chargeId: charge.id, amountCents: cents, method: 'card', reference: `demo-${Date.now()}` })
        );
        if (saved) {
          setReceipt({ amountCents: cents, label: 'Demo payment (no money moved)', reference: 'demo' });
          setStep('done');
        }
        return;
      }
      const result = await postJson('/api/stripe/checkout', { chargeId: charge.id, amountCents: cents });
      if (result?.simulated) {
        setReceipt({
          amountCents: result.amountCents ?? cents,
          label: result.label || 'Simulated (demo)',
          reference: result.reference,
        });
        setStep('done');
        await refreshDb();
        return;
      }
      setCheckout(result);
      setStep('checkout');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function finishCheckout() {
    setStep('confirming');
    try {
      const result = await getCheckoutResult(checkout.sessionId);
      if (result.status !== 'complete' || result.chargeId !== charge.id) {
        throw new Error('Stripe has not confirmed this payment. You have not been charged.');
      }
      const label = METHOD_LABELS[result.method] ?? 'Stripe';
      setReceipt({
        amountCents: result.amountCents,
        label,
        reference: result.reference,
        processing: result.paymentStatus !== 'paid',
      });
      setStep('done');
      await refreshDb();
    } catch (err) {
      setError(err.message);
      setStep('problem');
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !locked && onClose()}>
      <DialogContent className={cn('max-h-[90vh] overflow-y-auto', step === 'checkout' ? 'sm:max-w-2xl' : 'sm:max-w-lg')}>
        <DialogHeader>
          <DialogTitle>Pay rent for {monthLabel(charge.period)}</DialogTitle>
          <DialogDescription>
            {charge.unit_name}, {charge.property_name} · {money(charge.balance_cents, { precise: true })} outstanding
          </DialogDescription>
        </DialogHeader>

        {step === 'choose' && (
          <form id='pay-form' onSubmit={start} className='flex flex-col gap-5'>
            <Field label='Amount to pay' htmlFor='pay-amount' hint='Pay the full balance or a partial amount.'>
              <Input
                id='pay-amount'
                inputMode='decimal'
                autoComplete='off'
                value={amountText}
                onChange={(event) => setAmountText(event.target.value)}
              />
            </Field>
            <div className='flex flex-col gap-2 rounded-lg border border-border/70 p-3 text-sm'>
              <span className='flex items-center gap-2 font-semibold'>
                <CreditCard className='size-4 text-primary' aria-hidden='true' />
                <Building className='size-4 text-primary' aria-hidden='true' />
                Card or US bank account
              </span>
              <span className='text-xs leading-relaxed text-muted-foreground'>
                {demo
                  ? 'Demo mode: no real payment is taken. A sample payment is recorded in this browser only.'
                  : simulated
                    ? 'Simulated (demo): no real money moves. A clearly labeled sample payment is recorded on this demo account.'
                    : testMode
                      ? 'Stripe test mode: no real money moves. Use Stripe test cards or test bank accounts only.'
                    : online
                      ? 'Secure checkout by Stripe. Bank (ACH) payments take a few business days to settle and show as processing until then.'
                      : 'Online payment is not set up yet. Contact management to pay another way.'}
              </span>
            </div>
            {error && (
              <p role='alert' className='text-sm text-destructive'>
                {error}
              </p>
            )}
          </form>
        )}

        {step === 'checkout' && checkout && <StripeCheckout clientSecret={checkout.clientSecret} onComplete={finishCheckout} />}

        {step === 'confirming' && (
          <p role='status' className='flex items-center justify-center gap-2 py-10 text-muted-foreground'>
            <Loader2 className='size-4 animate-spin' aria-hidden='true' />
            Confirming your payment…
          </p>
        )}

        {step === 'done' && receipt && (
          <div className='flex flex-col items-center gap-2 py-6 text-center'>
            {receipt.processing ? (
              <Clock className='size-10 text-primary' aria-hidden='true' />
            ) : (
              <CheckCircle2 className='size-10 text-primary' aria-hidden='true' />
            )}
            <p className='font-display text-2xl font-bold tabular-nums'>{money(receipt.amountCents, { precise: true })}</p>
            <p className='text-sm text-muted-foreground'>
              {receipt.processing ? `${receipt.label} payment submitted — it will show as paid once the bank settles it.` : `Paid with ${receipt.label}`}
            </p>
            {receipt.reference && receipt.reference !== 'demo' && (
              <p className='break-all text-xs text-muted-foreground'>Reference {receipt.reference}</p>
            )}
          </div>
        )}

        {step === 'problem' && (
          <p role='alert' className='py-4 text-sm leading-relaxed text-destructive'>
            {error}
          </p>
        )}

        <DialogFooter>
          {step === 'choose' && (
            <>
              <Button variant='outline' onClick={onClose}>
                Cancel
              </Button>
              <Button type='submit' form='pay-form' disabled={busy || (!demo && !online && !simulated)}>
                {busy ? 'Preparing…' : demo || simulated ? 'Record demo payment' : 'Continue to payment'}
              </Button>
            </>
          )}
          {(step === 'checkout' || step === 'problem') && (
            <Button variant='outline' onClick={onClose}>
              Close
            </Button>
          )}
          {step === 'done' && <Button onClick={onClose}>Done</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
