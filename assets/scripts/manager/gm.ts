import { _decorator, Component, director, game, Node, EventTarget, Game } from 'cc';
import { audioMgr } from './audioManager';
import { BasePlat } from '../sdk/plat/BasePlat';
import { ccTimeTools } from '../extention/timeTools';
import { GameEvent } from './configData';
import { pData } from './playerData';
import { uiMgr } from './UIManager';
import { dailyTaskMgr } from './dailyTaskManager';
const { ccclass, property, executionOrder } = _decorator;

export enum PlatType {
    /**网页h5 */
    h5 = "h5",
    /**抖音 */
    tt = "tt",
    /**微信 */
    wx = "wx",
    /**快手 */
    ks = "ks",
}
@ccclass('gm')
// 场景内的 UILoading 会在 onEnable 订阅事件，须先创建事件中心。
@executionOrder(-100)
export class gm extends Component {
    static API: BasePlat = null;
    static hgSdk: any = null;
    static platType: PlatType = PlatType.h5;
    /**是否是调试模式 */
    static isDebug: boolean = true;
    /**是否已经登录 */
    static isLogin: boolean = false;
    /**游戏是否全局暂停 */
    static isGamePause: boolean = false;
    /**是否白名单 */
    static isWhiteList: boolean = false;
    /**版本号 */
    static version: string = "1.1";

    static Event: EventTarget;
    protected onLoad(): void {
        this.initData();
    }

    initData() {
        director.addPersistRootNode(this.node);
        gm.Event = new EventTarget();

        //调试模式下，不打印日志
        if (!gm.isDebug) {
            console.log = () => { };
        }

        audioMgr.initAudio(this.node);
        this.addListener();
        this.schedule(() => dailyTaskMgr.updateOnlineTime(), 5);
    }

    /**增加监听 */
    addListener() {
        game.on(Game.EVENT_HIDE, () => {
            console.log("进入后台");
            dailyTaskMgr.setForeground(false);
            gm.gamePause();
            pData.SDKReportLevelExit();
            audioMgr.closeBackgroundMusic();
        }, this);
        game.on(Game.EVENT_SHOW, () => {
            console.log("恢复前台");
            dailyTaskMgr.setForeground(true);
            gm.gameResume();
            //微信的回调需要单独写
            if (gm.platType == PlatType.wx && gm.API.isShare && gm.API.lastShareTime != 0) {
                let curTime = ccTimeTools.getTime();
                let offsetTime = curTime - gm.API.lastShareTime;

                let call = ()=>{
                    gm.API.lastShareTime = 0;
                    gm.API.isShare = false;
                    gm.API.shareFailCount = 0;
                    gm.API.shareSuccess && gm.API.shareSuccess();
                }

                //超过3秒算成功
                if(offsetTime >= 3){
                    call();
                }else{
                    gm.API.shareFailCount++;
                    //失败3次算成功
                    if(gm.API.shareFailCount >= 3){
                        call();
                    }else{
                        uiMgr.showTips("分享失败");
                    }
                }
            }
            audioMgr.playBackgroundMusic();
        }, this);
    }

    /**游戏暂停 */
    static gamePause(){
        if (gm.isGamePause) {
            return;
        }

        gm.isGamePause = true;
        audioMgr.stopWalkEffect();
        gm.Event.emit(GameEvent.gamePause);
    }

    /**游戏继续 */
    static gameResume(){
        if (!gm.isGamePause) {
            return;
        }

        gm.isGamePause = false;
        gm.Event.emit(GameEvent.gameResume);
    }
}
