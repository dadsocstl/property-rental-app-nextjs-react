import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { dollars } from '@/lib/offmarket/net-sheet';
import { DISCLAIMER, SOURCES } from '@/lib/offmarket/sources';

const INK = '#1a1a1a';
const MUTED = '#6b6b6b';
const RULE = '#d6d6d6';
const ACCENT = '#f59e00';

const styles = StyleSheet.create({
  page: { paddingTop: 48, paddingHorizontal: 48, paddingBottom: 52, fontFamily: 'Helvetica', fontSize: 10, color: INK },
  bar: { width: 36, height: 4, backgroundColor: ACCENT, marginBottom: 12 },
  company: { fontSize: 16, fontFamily: 'Helvetica-Bold' },
  title: { marginTop: 4, fontSize: 11, color: MUTED },
  rule: { borderBottomWidth: 0.6, borderBottomColor: RULE, marginVertical: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  muted: { color: MUTED },
  total: { marginTop: 8, padding: 8, backgroundColor: ACCENT, flexDirection: 'row', justifyContent: 'space-between' },
  totalLabel: { fontFamily: 'Helvetica-Bold' },
  note: { marginTop: 16, fontSize: 8, color: MUTED, lineHeight: 1.4 },
  h: { fontFamily: 'Helvetica-Bold', marginTop: 10, marginBottom: 6 },
});

function Line({ label, value, muted }) {
  if (value == null) return null;
  return (
    <View style={styles.row}>
      <Text style={muted ? styles.muted : undefined}>{label}</Text>
      <Text>{value}</Text>
    </View>
  );
}

export default function NetSheetPdf({ sheet, projection, generatedAt }) {
  return (
    <Document>
      <Page size='LETTER' style={styles.page}>
        <View style={styles.bar} />
        <Text style={styles.company}>Timeless Carat Properties</Text>
        <Text style={styles.title}>Seller net-sheet estimate</Text>
        <Text style={styles.muted}>{generatedAt} · America/Chicago · Not tax or legal advice</Text>
        <View style={styles.rule} />
        <Line label='Sale price' value={dollars(sheet.lines.salePriceCents)} />
        <Line label='Mortgage payoff' value={dollars(-sheet.lines.mortgagePayoffCents)} />
        <Line label='Commission' value={dollars(-sheet.lines.commissionCents)} />
        <Line label='Seller concessions' value={dollars(-sheet.lines.sellerConcessionsCents)} />
        <Line label='Title fees' value={sheet.lines.titleFeesEntered ? dollars(-sheet.lines.titleFeesCents) : 'Enter a quote'} muted={!sheet.lines.titleFeesEntered} />
        <Line label='Escrow / closing-service fees' value={sheet.lines.escrowFeesEntered ? dollars(-sheet.lines.escrowFeesCents) : 'Enter a quote'} muted={!sheet.lines.escrowFeesEntered} />
        <Line label='Recording fees' value={dollars(-sheet.lines.recordingFeesCents)} />
        <Line label='Transfer tax' value={dollars(-sheet.lines.transferTaxCents)} />
        <Line label='Prorated taxes' value={dollars(-sheet.lines.proratedTaxesCents)} />
        <Line label='Prorated HOA' value={dollars(-sheet.lines.proratedHoaCents)} />
        <Line label='Repairs' value={dollars(-sheet.lines.repairsCents)} />
        <Line label='Other closing costs' value={dollars(-sheet.lines.otherClosingCostsCents)} />
        <Line label='Bridge-loan cost' value={dollars(-sheet.lines.bridgeTotalCents)} />
        <View style={styles.total}>
          <Text style={styles.totalLabel}>Estimated walk-away (before tax)</Text>
          <Text style={styles.totalLabel}>{dollars(sheet.walkAwayBeforeTaxCents)}</Text>
        </View>
        <Text style={styles.h}>Capital gains estimate</Text>
        <Line label='Adjusted basis' value={dollars(sheet.tax.adjustedBasisCents)} />
        <Line label='Realized gain' value={dollars(sheet.tax.realizedGainCents)} />
        <Line label='Section 121 exclusion' value={dollars(sheet.tax.excludedCents)} />
        <Line label='Unrecaptured Section 1250 gain' value={dollars(sheet.tax.unrecaptured1250Cents)} />
        <Line label='Estimated tax' value={dollars(sheet.tax.estimatedTaxCents)} />
        <Line label='Estimated walk-away (after tax)' value={sheet.walkAwayAfterTaxCents != null ? dollars(sheet.walkAwayAfterTaxCents) : 'Enter your long-term capital-gains rate to figure this'} />
        {projection ? (
          <>
            <Text style={styles.h}>Rent versus sell (year {projection.years.at(-1)?.year})</Text>
            <Line label='Sell now (after tax, if figured)' value={dollars(projection.comparison.sellNowWalkAwayAfterTaxCents)} />
            <Line label='Keep as a rental, then sell (after tax, if figured)' value={dollars(projection.comparison.keepThenSellAfterTaxCents)} />
          </>
        ) : null}
        <Text style={styles.note}>{DISCLAIMER}</Text>
        <Text style={styles.note}>
          Sources: {SOURCES.moTransferTax.source}; {SOURCES.sec121.source}; {SOURCES.unrecaptured1250.source}; {SOURCES.depreciationPeriod.source}. Retrieved 30 November 2026.
        </Text>
      </Page>
    </Document>
  );
}
