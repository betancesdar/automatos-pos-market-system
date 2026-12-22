import Image from 'next/image';

/** Logo blanco de automatos para uso en fondos oscuros. Nítido a cualquier tamaño. */
export function BrandLogoWhite({ className = 'h-9 w-9', priority }: { className?: string; priority?: boolean }) {
  return (
    <Image
      src="/mainlogo-white.png"
      alt="Automatos"
      width={1536}
      height={1024}
      priority={priority}
      className={`object-contain ${className}`}
    />
  );
}
