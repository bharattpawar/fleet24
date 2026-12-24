import { appStyles } from '../../theme/appStyles';
import React, { useState } from 'react';
import { StyleProp, StyleSheet, View } from 'react-native';
import { Image, type ImageStyle } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { HOME_ART, HomeArtKey } from '../../theme/homeArt';
import { resolveImage } from '../../utils/imageRef';
import { home } from '../../theme/homeTheme';
import { useSection } from '../../context/SectionContext';

/** Milliseconds a downloaded photo takes to fade in. */
const FADE = 150;

/**
 * Image with a fixed fallback order so the app never shows a broken image:
 * 1. the admin's image (uploaded media, built-in food photograph or URL)
 * 2. the built-in food photograph `fallback`
 * 3. a neutral placeholder
 * The built-in photographs are all cooked food, so Grocery goes straight to the placeholder.
 */
export function HomeImage(props: HomeImageProps) {
  const isGrocery = useSection() === 'grocery';
  const fallback = isGrocery ? undefined : props.fallback;
  return <HomeImageContent key={`${props.source ?? ''}:${fallback ?? ''}`} {...props} fallback={fallback} icon={isGrocery ? 'basket-outline' : 'restaurant-outline'} />;
}

interface HomeImageProps {
  source?: string | null;
  fallback?: HomeArtKey;
  alt?: string;
  style?: StyleProp<ImageStyle>;
  fit?: 'cover' | 'contain';
}

function HomeImageContent({ source, fallback, alt, style, fit = 'cover', icon }: HomeImageProps & { icon: 'basket-outline' | 'restaurant-outline' }) {
  const primary = resolveImage(source);
  const [stage, setStage] = useState<0 | 1 | 2>(primary ? 0 : fallback ? 1 : 2);
  const src = stage === 0 ? primary : stage === 1 && fallback ? HOME_ART[fallback] : null;

  if (!src) {
    return (
      <View style={[styles.placeholder, style as object]} accessible={Boolean(alt)} accessibilityLabel={alt}>
        <Ionicons name={icon} size={22} color={home.muted} />
      </View>
    );
  }
  return (
    <Image
      source={src}
      style={[styles.fill, style]}
      contentFit={fit}
      cachePolicy="memory-disk"
      // Bundled art is there at once; only a download fades in.
      transition={typeof src === 'number' ? 0 : FADE}
      accessible={Boolean(alt)}
      accessibilityLabel={alt}
      alt={alt}
      onError={() => setStage(current => (current === 0 && fallback ? 1 : 2))}
    />
  );
}

const styles = appStyles({
  // Explicit size: on web a bundled image otherwise takes its natural 512px size.
  fill: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  placeholder: { ...StyleSheet.absoluteFill, backgroundColor: home.pill, alignItems: 'center', justifyContent: 'center' },
});
