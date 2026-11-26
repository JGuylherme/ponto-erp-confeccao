export function MetricCard({ title, value, note, icon: Icon, tone }) {
  return (
    <article className={`metric-card metric-card-${tone}`}>
      <div className="metric-top">
        <span>{title}</span>
        <i className="metric-icon">
          <Icon size={17} strokeWidth={1.8} />
        </i>
      </div>
      <strong className="metric-value">{value}</strong>
      <small>{note}</small>
    </article>
  );
}
