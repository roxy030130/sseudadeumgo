// Firebase 연결 값. 공개되어도 되는 값이며, 접근 권한은 firestore.rules 가 막는다.
// firebase 를 null 로 바꾸면 이 기기에만 저장되는 체험 모드가 된다.
window.CONFIG = {
  firebase: {
    apiKey: 'AIzaSyCFaaDTkuDFVSGfxFOnd2Qy13CUiSpppKM',
    authDomain: 'sseudadeumgo.firebaseapp.com',
    projectId: 'sseudadeumgo',
    appId: '1:681366401826:web:97868fedd32d51a9f9eb7b',
  },

  // 휴대폰 알림을 보내는 서버 주소. 비어 있으면 알림 기능이 보이지 않는다.
  push: 'https://sseudadeumgo-push.sseudadeumgo.workers.dev',
};
