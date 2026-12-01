export default function Disclaimer({ className = '' }) {
  return (
    <p className={`text-sm leading-relaxed text-muted-foreground ${className}`}>
      This is an estimate, not tax, legal, or financial advice. Figures use the assumptions you enter and cited
      public sources. Confirm amounts with a qualified tax professional, a title or closing company, and the
      recorder of deeds before you act.
    </p>
  );
}
