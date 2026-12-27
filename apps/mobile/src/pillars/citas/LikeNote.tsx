import type { ReceivedLike } from '@lumen/contracts';
import { Card, Text } from '@lumen/ui';
import { Comment } from './Comment';
import { useLikedText } from './useLikedText';

/** Qué le gustó de tu perfil y qué te escribió; sin nada de eso, no sale. */
export function LikeNote({
  name,
  like: { item, comment },
}: {
  name: string;
  like: Pick<ReceivedLike, 'item' | 'comment'>;
}) {
  const likedText = useLikedText();
  if (!item && !comment) return null;
  return (
    <Card>
      {item ? <Text variant="bodySm">{likedText(name, item)}</Text> : null}
      {comment ? <Comment text={comment} /> : null}
    </Card>
  );
}
