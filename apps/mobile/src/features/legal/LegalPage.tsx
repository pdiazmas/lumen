import {
  ORDER_ACCEPT_MINUTES,
  ISSUE_WINDOW_HOURS,
  CLAIM_REVIEW_HOURS,
  AUTO_REFUND_MAX_CENTS,
  AD_ATTRIBUTION_DAYS,
  AD_COMMISSION_PERCENT,
  CLAIM_AFTER_DAYS,
  CLAIM_LIMIT_DAYS,
  RETURN_DAYS,
  SHIP_LIMIT_DAYS,
  SETTLEMENT_COMMISSION_PERCENT,
  SHOP_COMMISSION_PERCENT,
} from '@lumen/contracts';
import { Button, SecurityAlert, Text, space } from '@lumen/ui';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { pillarList } from '@/pillars/names';
import { compiledPillars } from '@/pillars/registry';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSession } from '@/state/session';
import { isLegalDocument, legalTitleKey, type LegalDocument } from './documents';

interface Section {
  heading: string;
  text: string;
  /** Solo vale si este binario trae ese pilar. */
  pillar?: string;
}

/** Lo que explica «Borrar tu cuenta», a mano: con sesión o sin ella, también en la web (NUC-23). */
function DeleteActions() {
  const { t } = useTranslation();
  const signedIn = useSession((s) => s.status === 'signedIn');
  return (
    <>
      <Button
        label={t(signedIn ? 'privacy.delete' : 'welcome.haveAccount')}
        block
        onPress={() => router.push(signedIn ? '/privacidad/borrar' : '/entrar')}
      />
      <Button
        label={t('support.contact')}
        variant="secondary"
        block
        onPress={() => router.push(signedIn ? '/ayuda/nuevo' : '/recuperar/soporte')}
      />
    </>
  );
}

/** El aviso de contenido ilegal: el contacto sobre menores que pide Google Play, sin cuenta (CUM-02). */
function ReportAction() {
  const { t } = useTranslation();
  return <Button label={t('legal.report')} block onPress={() => router.push('/legal/aviso')} />;
}

/** Lo que se puede hacer desde un documento, al pie. */
const ACTIONS: Partial<Record<LegalDocument, ReactNode>> = {
  'borrar-cuenta': <DeleteActions />,
  'proteccion-menores': <ReportAction />,
};

/** Un documento legal, por apartados. */
export default function LegalPage() {
  const { t } = useTranslation();
  /** Desde un pilar, lo suyo va delante. */
  const { doc, pilar } = useLocalSearchParams<{ doc: string; pilar?: string }>();
  if (!isLegalDocument(doc)) return <Redirect href="/legal" />;
  // Los textos nombran solo los pilares de esta versión (TRV-18).
  const sections = t(`legal.doc.${doc}.sections`, {
    returnObjects: true,
    pillars: pillarList(t),
    foodCommission: SETTLEMENT_COMMISSION_PERCENT,
    shopCommission: SHOP_COMMISSION_PERCENT,
    adCommission: AD_COMMISSION_PERCENT,
    acceptMinutes: ORDER_ACCEPT_MINUTES,
    claimHours: ISSUE_WINDOW_HOURS,
    reviewHours: CLAIM_REVIEW_HOURS,
    autoRefund: AUTO_REFUND_MAX_CENTS / 100,
    shipDays: SHIP_LIMIT_DAYS,
    missingDays: CLAIM_AFTER_DAYS,
    answerDays: CLAIM_LIMIT_DAYS,
    returnDays: RETURN_DAYS,
    adDays: AD_ATTRIBUTION_DAYS,
  }) as Section[];
  const pillars: readonly string[] = compiledPillars();
  const valid = sections.filter((s) => !s.pillar || pillars.includes(s.pillar));
  const own = pilar ? valid.filter((s) => s.pillar === pilar) : [];
  const shown = [...own, ...valid.filter((s) => !own.includes(s))];
  return (
    <Screen
      header={<ScreenHeader title={t(legalTitleKey(doc))} leading={<BackButton />} />}
      footer={ACTIONS[doc]}
    >
      <SecurityAlert tone="info" title={t('legal.draftTitle')} text={t('legal.draft')} />
      <Text variant="bodySm" tone="inkMuted">
        {t('legal.version')}
      </Text>
      {shown.map((s) => (
        <View key={s.heading} style={{ gap: space[1] }}>
          <Text variant="titleSm" accessibilityRole="header">
            {s.heading}
          </Text>
          <Text>{s.text}</Text>
        </View>
      ))}
    </Screen>
  );
}
