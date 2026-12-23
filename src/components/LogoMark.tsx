// The "M + flame" symbol on its own, for use on coloured tiles.
// The full logo with the name is in public/icons/logo-*.svg.
export default function LogoMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="40 30 432 432" aria-hidden="true">
      <path fill="#fff" d="M64 452V180H132L256 346 380 180H448V452H368V312L256 456 144 312V452Z" />
      <path fill="#ffb400" d="M268 36C276 98 322 138 322 200C322 240 293 270 256 270C219 270 190 241 190 204C190 172 206 147 223 128C224 150 232 164 245 170C240 120 246 76 268 36Z" />
    </svg>
  );
}
