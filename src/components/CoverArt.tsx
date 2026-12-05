import { useEffect, useState } from 'react';
import { Music } from 'lucide-react';

interface CoverArtProps {
  blob?: Blob;
  alt: string;
  className?: string;
}

export function CoverArt({ blob, alt, className = 'h-10 w-10' }: CoverArtProps) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [blob]);

  if (!url) {
    return (
      <div
        className={`flex shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-600 ${className}`}
      >
        <Music className="h-4 w-4" />
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={alt}
      className={`shrink-0 rounded-lg border border-zinc-800/80 object-cover ${className}`}
    />
  );
}
