import { useI18n } from "../i18n/I18n.tsx";

export function Legend() {
  const { t } = useI18n();
  return (
    <details className="legend">
      <summary>{t("legend.title")}</summary>
      <ul>
        <li>
          <span className="legend__box state-opened" aria-hidden="true" />
          {t("legend.opened")}
        </li>
        <li>
          <span className="legend__box state-listed" aria-hidden="true" />
          {t("legend.listed")}
        </li>
        <li>
          <span className="legend__box state-failed" aria-hidden="true" />
          {t("legend.failed")}
        </li>
        <li>
          <span className="legend__line relation-derived_from" aria-hidden="true" />
          {t("legend.derived")}
        </li>
        <li>
          <span className="legend__line relation-supports" aria-hidden="true" />
          {t("legend.supports")}
        </li>
        <li>
          <span className="legend__line relation-contradicts" aria-hidden="true" />
          {t("legend.contradicts")}
        </li>
        <li className="legend__note">{t("legend.verified")}</li>
      </ul>
    </details>
  );
}
