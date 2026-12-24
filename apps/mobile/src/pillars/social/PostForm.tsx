import { CAPTION_MAX, LOCATION_MAX, type Music } from '@lumen/contracts';
import { Switch, TextField } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

export interface PostFields {
  caption: string;
  location: string;
  hideLikes: boolean;
  aiGenerated: boolean;
  /** Se elige en el editor de vídeo; aquí solo se conserva. */
  music: Music | null;
}

export const emptyFields: PostFields = {
  caption: '',
  location: '',
  hideLikes: false,
  aiGenerated: false,
  music: null,
};

/** Pie de foto, ubicación y opciones (m-soc-publicar). La etiqueta de IA no se cambia al editar. */
export function PostForm({
  fields,
  onChange,
  editing,
}: {
  fields: PostFields;
  onChange: (fields: PostFields) => void;
  editing?: boolean;
}) {
  const { t } = useTranslation();
  const set = (change: Partial<PostFields>) => onChange({ ...fields, ...change });
  return (
    <>
      <TextField
        label={t('social.caption')}
        help={t('social.captionHelp')}
        value={fields.caption}
        onChangeText={(caption) => set({ caption })}
        maxLength={CAPTION_MAX}
        multiline
      />
      <TextField
        label={t('social.location')}
        help={t('social.locationHelp')}
        value={fields.location}
        onChangeText={(location) => set({ location })}
        maxLength={LOCATION_MAX}
      />
      <View>
        {editing ? null : (
          <Switch
            label={t('social.aiLabel')}
            description={t('social.aiLabelText')}
            value={fields.aiGenerated}
            onChange={(aiGenerated) => set({ aiGenerated })}
          />
        )}
        <Switch
          label={t('social.hideLikes')}
          value={fields.hideLikes}
          onChange={(hideLikes) => set({ hideLikes })}
          last
        />
      </View>
    </>
  );
}

/** Los campos tal y como los espera el servidor. */
export const toBody = (fields: PostFields) => ({
  caption: fields.caption.trim(),
  location: fields.location.trim() || null,
  hideLikes: fields.hideLikes,
  music: fields.music,
});
