/* =========================================================
   소문의 낙원 — 동화책 인터랙션 (jQuery)
   - 표지를 클릭하면              → 첫 장이 넘어가며 책이 펼쳐짐
                                    (동시에 양옆 날짜·장소가 부드럽게 작아짐)
   - 오른쪽 쪽 클릭                → 다음 장
   - 왼쪽 쪽 클릭                  → 이전 장
   - 마지막 장을 넘기면            → 뒤표지만 보임 / 다시 클릭하면 이전 장
   - 마우스가 책 영역을 벗어나면    → 책이 다시 닫힘
   ========================================================= */
$(function () {
  // 0) 1440×760 포스터를 창 크기에 맞춰 통째로 축소/확대 (레이아웃은 그대로)
  function fitPoster() {
    var fit = Math.min(window.innerWidth / 1440, window.innerHeight / 760);
    document.documentElement.style.setProperty('--fit', fit);
  }
  $(window).on('resize', fitPoster);
  fitPoster();

  var FLIP_MS = 1000;        // css의 --flip 과 같은 값
  var STAGGER_MS = 160;      // 여러 장을 한꺼번에 넘길 때 장 사이 간격
  var CLOSE_FLIP_MS = 1050;  // css의 .is-closing 넘김 시간
  var CLOSE_STAGGER_MS = 110;// 덮을 때는 장들이 차르르 겹치듯 조금 더 촘촘하게
  var LEAVE_DELAY_MS = 350;  // 마우스가 잠깐 스쳐 나간 건 무시 (그 안에 돌아오면 안 닫힘)
  var LEAD_MS = 450;         // 뒤표지 → 가운데로 먼저 옮기는 시간

  var $zone   = $('.book-zone');
  var $book   = $('.book');
  var $leaves = $('.leaf');
  var $hint   = $('.hint');
  var $poster = $('.poster');
  var N = $leaves.length;    // 종이 장 수 (4장: 표지 / 2-3 / 4-5 / 6-뒤표지)
  var current = 0;           // 넘어간 장 수 (0 = 닫힘, N = 뒤표지)
  var tokens = [];           // 장마다 마지막 애니메이션 번호 (겹침 방지)
  // 책장을 세로 띠로 잘라 이어 붙이기 (넘길 때 종이처럼 휘도록)
  var STRIPS = 12, PW = 360, SW = PW / STRIPS, AMP = 6.5;   // AMP: 모서리 띠가 꺾이는 최대 각도
  function makeSheet($face, offset) {
    return $face.clone().removeClass('face front back').addClass('sheet').css('left', -offset);
  }
  $leaves.each(function () {
    var $leaf = $(this);
    var $front = $leaf.children('.face.front');
    var $back  = $leaf.children('.face.back');
    var $parent = $leaf;
    for (var k = 0; k < STRIPS; k++) {
      var t = (k + 1) / STRIPS;                        // 책등 0 → 모서리 1
      var $strip = $('<div class="strip" aria-hidden="true"></div>').css({ left: k ? SW : 0, width: SW });
      $strip[0].style.setProperty('--amp', (AMP * t).toFixed(2) + 'deg');
      $strip[0].style.setProperty('--shade', (0.03 + 0.22 * t * t).toFixed(3));
      $('<div class="slice slice-front"></div>').append(makeSheet($front, k * SW)).appendTo($strip);
      var $sb = $('<div class="slice slice-back"></div>').append(makeSheet($back, PW - (k + 1) * SW)).appendTo($strip);
      if ($back.hasClass('back-cover')) {          // 뒤표지 모서리 라운드 (Figma)
        if (k === 0) $sb.addClass('is-spine-edge');
        if (k === STRIPS - 1) $sb.addClass('is-outer-edge');
      }
      $parent.append($strip);
      $parent = $strip;                                 // 다음 띠는 이 띠 끝에 이어 붙음
    }
    // 원래 면은 남겨 두고(멈춰 있을 땐 이게 보임), 띠는 넘기는 동안에만 보임
  });
  $book.append('<div class="back-shadow"></div>');   // Figma 뒤표지 그림자

  var shapeTimer = null;     // 책 위치·양옆 정보 크기를 늦게 바꾸는 타이머
  var leaveTimer = null;     // 마우스 이탈 후 닫기 대기 타이머

  // 페이지 사진을 미리 디코딩해 두어 첫 넘김에서 끊기지 않게
  $('.photo, .cover-painting img').each(function () {
    if (this.decode) this.decode().catch(function () {});
  });

  // 쌓이는 순서: 넘어간 장은 나중 것이 위, 안 넘어간 장은 앞의 것이 위
  function restingZ(i) {
    return $leaves.eq(i).hasClass('is-flipped') ? i + 1 : N - i;
  }

  function flipLeaf(i, toFlipped, delay) {
    var $leaf = $leaves.eq(i);
    var token = (tokens[i] || 0) + 1;
    tokens[i] = token;

    setTimeout(function () {
      // 넘어가는 동안에는 가장 위로
      // 휘는 애니메이션을 처음부터 다시 시작
      $leaf.removeClass('turn-fwd turn-back');
      void $leaf[0].offsetWidth;
      $leaf.css('z-index', 100 + (toFlipped ? i : N - i))
           .addClass('is-moving ' + (toFlipped ? 'turn-fwd' : 'turn-back'))
           .toggleClass('is-flipped', toFlipped);

      setTimeout(function () {
        if (tokens[i] !== token) return;   // 그 사이 다른 명령이 들어왔으면 무시
        $leaf.removeClass('is-moving turn-fwd turn-back').css('z-index', restingZ(i));
      }, $book.hasClass('is-closing') ? CLOSE_FLIP_MS : FLIP_MS);
    }, delay);
  }

  function goTo(target) {
    target = Math.max(0, Math.min(N, target));
    if (target === current) return;

    var closing = target === 0;
    var gap = closing ? CLOSE_STAGGER_MS : STAGGER_MS;
    var step = 0;
    var lead = 0;
    $book.toggleClass('is-closing', closing);

    // 뒤표지에서 되돌아갈 때: 책을 먼저 화면 가운데(책등 = 중심)로 옮긴 뒤 장을 넘긴다.
    // 그래야 넘어오는 장이 오른쪽 장소 정보를 덮지 않음
    if (current === N && target < N) {
      clearTimeout(shapeTimer);
      $book.removeClass('is-end').addClass('is-open');
      lead = LEAD_MS;
    }

    if (target > current) {
      for (var i = current; i < target; i++) flipLeaf(i, true, lead + step++ * gap);
    } else {
      for (var j = current - 1; j >= target; j--) flipLeaf(j, false, lead + step++ * gap);
    }
    current = target;
    updateState();

    // 책 위치 이동과 양옆 정보 크기 변화:
    // 덮을 때는 장들이 거의 다 덮인 뒤에 책이 가운데로 미끄러지고 글씨가 커지게
    clearTimeout(shapeTimer);
    if (closing) {
      shapeTimer = setTimeout(updateShape, lead + (step - 1) * gap + FLIP_MS * 0.55);
    } else {
      updateShape();
    }
  }

  function updateShape() {
    // 책 위치: 닫힘(표지 가운데) / 펼침(책등 가운데) / 끝(뒤표지 가운데)
    $book.toggleClass('is-open', current > 0 && current < N)
         .toggleClass('is-end', current === N);
    // 책이 열려 있는 동안 양옆 날짜·장소를 작게 (CSS transition으로 부드럽게)
    $poster.toggleClass('is-book-open', current > 0);
    if (current === 0) $hint.removeClass('is-hidden'); // 다 닫힌 뒤에 다시 표시
  }

  function updateState() {
    $book.attr('data-page', current);

    // 마우스를 올렸을 때 들릴 장
    $leaves.removeClass('is-next is-prev');
    if (current > 0 && current < N) $leaves.eq(current).addClass('is-next');
    if (current > 1) $leaves.eq(current - 1).addClass('is-prev');

    // 지금 보이는 두 쪽에만 글자 등장 애니메이션
    $('.page').removeClass('is-shown');
    if (current > 0 && current < N) {
      $leaves.eq(current - 1).find('.face.back.page, .slice-back .page').addClass('is-shown');
      $leaves.eq(current).find('.face.front.page, .slice-front .page').addClass('is-shown');
    }

    if (current > 0) $hint.addClass('is-hidden');      // 펼치는 순간 바로 숨김
  }

  // 1) 표지 클릭 → 펼치기 / 2) 펼친 뒤 클릭: 뒤표지면 이전 장, 아니면 오른쪽=다음 / 왼쪽=이전
  $zone.on('click', function (e) {
    if (current === 0) {
      if ($(e.target).closest('.leaf').length) goTo(1);
      return;
    }
    if (current === N) { goTo(N - 1); return; }

    // 포스터가 축소돼 있어도 맞도록 화면에 보이는 실제 크기로 계산
    var rect = $zone[0].getBoundingClientRect();
    if (e.clientX - rect.left >= rect.width / 2) {
      goTo(current + 1);
    } else if (current > 1) {
      goTo(current - 1);
    }
  });

  // 3) 책 영역을 벗어나면 닫기
  //    바로 닫지 않고 잠깐 기다렸다가, 돌아오면 취소
  $zone.on('mouseleave', function () {
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(function () { goTo(0); }, LEAVE_DELAY_MS);
  });
  $zone.on('mouseenter', function () {
    clearTimeout(leaveTimer);
  });

  $leaves.each(function (i) { $(this).css('z-index', restingZ(i)); });
  updateState();
  updateShape();
});
