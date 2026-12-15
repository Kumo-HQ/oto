<div class="face"><slot /></div>

<style>
  .face {
    position: relative;
    isolation: isolate;
    width: 100%;
    aspect-ratio: 1;
    border-radius: 50%;
    box-shadow: 0 6px 14px #10091466;
  }
  .face::before,
  .face::after {
    content: "";
    position: absolute;
    inset: 0;
    display: block;
    border-radius: 50%;
    pointer-events: none;
    z-index: 1;
  }
  .face :global(img) {
    mask-image: radial-gradient(
      circle closest-side,
      transparent 0 8%,
      black 8.45%
    );
    border-radius: 50%;
  }
  .face::after {
    background:
      radial-gradient(
        circle closest-side,
        transparent 7.8%,
        #100d17 8.1% 8.7%,
        #fff5dbb0 9%,
        #36263785 9.5% 13%,
        #fffadf88 13.4%,
        #130b1870 14% 18%,
        #ffffff52 18.4%,
        transparent 19% 95.8%,
        #fffede7a 96%,
        #140e1db0 96.6% 97.4%,
        transparent 97.6%
      ),
      conic-gradient(
        from 25deg,
        transparent 0deg 12deg,
        #fff7d724 30deg,
        transparent 53deg 189deg,
        #c7eaff26 210deg,
        transparent 228deg
      );
    mask-image: radial-gradient(
      circle closest-side,
      transparent 7.8%,
      black 8%
    );
  }
  .face::before {
    background: conic-gradient(
      #eadbbd,
      #bd9db1,
      #86bcc5,
      #f6efcf,
      #a28da6,
      #ffeaca,
      #eadbbd
    );
    mask-image: radial-gradient(
      circle closest-side,
      transparent 97%,
      black 97.5%
    );
    opacity: 0.85;
  }
</style>
