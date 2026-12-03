(() => {
  // Absolute seconds in the supplied 10:34.77 汤泉考场 4 号线 video.
  const cue = (at, by, prompt, hint, ...actions) => ({ at, by, prompt, hint, actions });
  const doubleBrake = (at, by, prompt) => cue(at, by, prompt, '按原片提示，轻点两下刹车。两次之间松开踏板。',
    'brake:press', 'brake:release', 'brake:press');
  const shift = (at, by, from, to, speed) => cue(at, by, `${from} 挡升 ${to} 挡`,
    `原片换挡参考约 ${speed} km/h。松油门后踩离合，挂入 ${to} 挡，再松离合。`,
    'clutch:press', `gear:${to}`, 'clutch:release');

  window.KE3_LESSON = {
    id: 'tangquan-route-4',
    title: '汤泉考场 4 号线 · 手动挡',
    duration: 634.766667,
    initial: { engine: true, belt: true },
    cues: [
      cue(13, 24, '请按口令起步', '打左灯、踩到底离合、挂一挡、放手刹，然后松开离合。',
        'signal:left', 'clutch:press', 'gear:1', 'handbrake:down', 'clutch:release'),
      cue(26.2, 32, '前方路口右转', '在转弯前打右转向灯。', 'signal:right'),
      cue(46.2, 58, '前方路口左转', '打开左转向灯，轻踩刹车减速。', 'signal:left', 'brake:press'),
      cue(79.3, 90, '停车等候来车', '原片在路口等候来车。踩刹车让行。', 'brake:press'),
      doubleBrake(119.4, 132, '通过公交站台'),
      doubleBrake(155.5, 167, '通过人行横道标志'),
      doubleBrake(236.6, 248, '前方路口直行'),
      shift(298.6, 305, 1, 2, 15),
      shift(305.2, 311, 2, 3, 25),
      shift(311.2, 319, 3, 4, 35),
      cue(324.4, 334, '前方请掉头', '打开左转向灯，向原片一样减速，轻点两下刹车。',
        'signal:left', 'brake:press', 'brake:release', 'brake:press'),
      cue(382, 385, '请完成超车动作', '打开左转向灯。', 'signal:left'),
      cue(407.4, 411, '请返回原车道', '打开右转向灯。', 'signal:right'),
      doubleBrake(436.6, 446, '前方路口直行'),
      cue(449.3, 453, '变更车道', '打开右转向灯。', 'signal:right'),
      doubleBrake(499.6, 511, '前方路口直行'),
      doubleBrake(523.7, 532.8, '会车减速'),
      doubleBrake(534.6, 540.4, '先通过前方路口'),
      cue(540.8, 551, '准备靠边停车', '看到原片的 3 km 标牌后，打开右转向灯。', 'signal:right'),
      cue(557.6, 565, '等待前方车辆驶离', '过路口后前方还有车辆，先踩刹车停车等待。', 'brake:press'),
      cue(566.1, 577, '前方有空间，恢复行驶', '确认前方车辆离开后，轻踩油门。', 'throttle:press'),
      cue(616.2, undefined, '停车、挂空挡、拉手刹、熄火', '用刹车停稳。踩离合，挂空挡，拉起手刹，关闭发动机，再松开离合。',
        'brake:press', 'clutch:press', 'gear:N', 'handbrake:up', 'engine:stop', 'clutch:release'),
      cue(626.5, 633, '操作完成后请下车', '确认车外安全后，打开驾驶侧车门，再关闭。', 'door:open', 'door:close'),
    ],
  };
})();
