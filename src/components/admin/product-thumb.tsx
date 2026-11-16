import { ImageIcon } from "lucide-react";
import Image from "next/image";

type ProductThumbProps = {
  image?: { url: string; alt_text: string | null } | null;
  size?: number;
};

export function ProductThumb({ image, size = 48 }: ProductThumbProps) {
  return (
    <div
      className="relative shrink-0 overflow-hidden rounded-md bg-muted"
      style={{ width: size, height: size }}
    >
      {image ? (
        <Image
          src={image.url}
          alt=""
          width={size}
          height={size}
          className="h-full w-full object-contain"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <ImageIcon
            aria-hidden="true"
            className="size-5 text-muted-foreground"
          />
        </div>
      )}
    </div>
  );
}
