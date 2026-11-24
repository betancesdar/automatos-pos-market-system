import Image from 'next/image';

/** Logo real de Automatos (mainlogo.png). Nítido a cualquier tamaño. */
export function BrandLogo({ className = 'h-9 w-9', priority }: { className?: string; priority?: boolean }) {
  return (
    <Image
      src="/mainlogo.png"
      alt="Automatos"
      width={1536}
      height={1024}
      priority={priority}
      className={`object-contain ${className}`}
    />
  );
}
