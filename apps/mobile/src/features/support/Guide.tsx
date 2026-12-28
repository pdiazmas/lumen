import { Button, Card } from '@lumen/ui';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { GUIDES, availableGuides, isGuideTopic } from './guides';

/** Guía de un pilar: preguntas frecuentes, con la buscada primero. */
export default function Guide() {
  const { t } = useTranslation();
  const { tema, q } = useLocalSearchParams<{ tema: string; q?: string }>();
  if (!isGuideTopic(tema) || !availableGuides().includes(tema)) return <Redirect href="/ayuda" />;
  const questions = [...GUIDES[tema].questions].sort((a, b) => Number(b === q) - Number(a === q));
  return (
    <Screen
      header={<ScreenHeader title={t(`support.guide.${tema}`)} leading={<BackButton />} />}
      footer={
        <Button
          label={t('support.contact')}
          variant="secondary"
          block
          onPress={() => router.push({ pathname: '/ayuda/nuevo', params: { tema } })}
        />
      }
    >
      {questions.map((id) => (
        <Card
          key={id}
          title={t(`support.faq.${tema}.${id}.q`)}
          description={t(`support.faq.${tema}.${id}.a`)}
        />
      ))}
    </Screen>
  );
}
