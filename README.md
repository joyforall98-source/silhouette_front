# silhouette_front
Silhouette Front FLASH GAME (Inspired by Shadez: The Black Operations, made by Sean Cooper(Creater of Boxhead))

- 3D판: https://joyforall98-source.github.io/silhouette_front/
- 2D판: https://joyforall98-source.github.io/silhouette_front/2d/

## 3D판 고치기
`index.html`은 `src/`에서 묶어 만든 파일입니다. `src/`를 고친 뒤 다시 빌드하세요.

```
cd src
npm install
node simtest.mjs   # 전투 계산 시험
node build.mjs     # ../index.html 만들기
```

- `data.js` 수치, `sim.js` 전투 계산, `view.js`·`models.js` 3D 화면, `audio.js` 소리, `main.js` 조작과 HUD, `page.html` 페이지
- 3D 화면은 [Three.js](https://threejs.org)(MIT)를 씁니다.
