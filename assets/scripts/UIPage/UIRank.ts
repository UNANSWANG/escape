import { _decorator, Animation, Color, EventTouch, Label, Layout, Node, Sprite } from 'cc';
import { zoomButton } from '../extention/zoomButton';
import { imgPath, UIPath } from '../manager/pathConfig';
import { uiMgr } from '../manager/UIManager';
import { UIBase } from './UIBase';
import { ccTools } from '../extention/generalTools';
import List from '../sdk/virtualList/List';
import { userMgr } from '../manager/userManager';
import { httpMgr } from '../sdk/network/httpManager';
import { urlConfig } from '../sdk/network/netConfig';
import { rankConfig } from '../json/jsonRank';
import { roleConfig } from '../json/jsonRole';
import { weaponsConfig } from '../json/jsonWeapons';
import { roleShowController } from '../controller/role/roleShowController';
const { ccclass, property } = _decorator;

@ccclass('UIRank')
export class UIRank extends UIBase {
    @property(Node)
    closeBtn: Node;

    @property(Node)
    rankScrol: Node;

    @property(Node)
    selfNode: Node;

    @property(Node)
    timeNode: Node;

    @property(Node)
    switchBtn: Node;

    @property(Node)
    tabList: Node;

    @property(Node)
    podiumLab: Node;

    @property(Node)
    roleList: Node;

    @property(Sprite)
    titleSp: Sprite;

    @property(Label)
    valueLab: Label;

    /**当前页面索引 */
    pageIdx = 0;
    /**是否在等待数据 */
    isWaitingData = false;
    /**排行榜数据 */
    rankData: any[] = [];
    /**自身数据 */
    selfData: any = {};

    /**页签接口参数 */
    private tabListArr = ["money","rank","luck"];
    /**领奖台文本 */
    private podiumLabArr = ["单局收益最高排名","段位最高排名","当日欧皇排名"];
    /**榜单数据描述*/
    private rankDescArr = ["财富值","最高段位","最高收益"];

    private requestId = 0;

    protected onLoad(): void {
        this.bindBtn();
    }

    onUI_Open(data?: any) {
        this.initData();
    }

    initData() {
        this.pageIdx = 0;
        this.tabList.active = false;
        this.isWaitingData = false;
        this.refreshPage();
    }

    bindBtn() {
        this.closeBtn.addComponent(zoomButton).onClick = this.clickCloseBtn.bind(this);
        const switchButton = this.switchBtn.getComponent(zoomButton) || this.switchBtn.addComponent(zoomButton);
        switchButton.onClick = this.clickSwitchBtn.bind(this);
        this.node.on(Node.EventType.TOUCH_START, this.onPageTouchStart, this, true);
        this.tabList.children.forEach((tab, index) => {
            const button = tab.getComponent(zoomButton) || tab.addComponent(zoomButton);
            button.onClick = this.clickPageBtn.bind(this, index);
        });
    }

    /**切换页面 */
    refreshPage() {
        this.rankScrol.active = false;
        this.selfNode.active = false;
        this.roleList.children.forEach(roleNode => roleNode.active = false);
        this.timeNode.active = this.pageIdx == 2;
        this.podiumLab.getComponent(Label).string = this.podiumLabArr[this.pageIdx];
        this.valueLab.string = this.rankDescArr[this.pageIdx];
        ccTools.loadImg(this.titleSp, imgPath.rankTitle + this.pageIdx);

        this.tabList.children.forEach((tab, index) => {
            tab.getChildByName("normal").active = index != this.pageIdx;
            tab.getChildByName("select").active = index == this.pageIdx;
        });

        this.isWaitingData = true;
        const requestId = ++this.requestId;
        const list = this.rankScrol.getComponent(List);
        httpMgr.post(urlConfig.rank, { type: this.tabListArr[this.pageIdx] }, (data) => {
            if (!this.isValid || requestId != this.requestId) {
                return;
            }
            console.log("获取排行榜数据成功", data);
            this.rankData = data.list;
            this.selfData = data.user;

            this.checkSelfData();
            this.refreshRoleList();
            this.rankScrol.active = true;
            list.numItems = this.rankData.length;
            if (this.rankData.length > 0) {
                list.scrollTo(0, 0);
            }
            this.refreshSelfData();
            this.selfNode.active = true;
            this.isWaitingData = false;
        }, () => {
            if (!this.isValid || requestId != this.requestId) {
                return;
            }
            uiMgr.showTips("获取排行榜数据失败");
            this.isWaitingData = false;
        });
    }

    refreshRoleList() {
        let roles = roleConfig.roleAllData;
        let weapons = weaponsConfig.getAllData().filter(weapon => weapon.kinds == 1);
        for (let idx = 0; idx < 3; idx++) {
            let roleNode = this.roleList.getChildByName("roleNode_" + idx);
            let data = this.rankData.find(rankData => Number(rankData.rank) == idx + 1);
            roleNode.active = !!data;
            if (!data) {
                continue;
            }
            roleNode.getChildByName("nameLab").getComponent(Label).string = data.nickname || `用户${data.uid}`;
            let roleShow = roleNode.getComponentInChildren(roleShowController);
            roleShow.setIsPlayerData(false);
            roleShow.setShowEquipment(false);
            if (roles.length > 0) {
                roleShow.setRoleId(roles[Math.floor(Math.random() * roles.length)].roleId);
            }
            roleShow.setWeaponId(weapons.length > 0
                ? weapons[Math.floor(Math.random() * weapons.length)].itemId
                : -1);
        }
    }

    setRankItemData(item, data, isSelf = false) {
        let medals = item.getChildByName("medals");
        let nameLab = item.getChildByName("nameLab").getComponent(Label);
        let valueLayout = item.getChildByName("valueLayout");
        let valueLab = valueLayout.getChildByName("valueLab").getComponent(Label);
        let valueImg = valueLayout.getChildByName("img").getComponent(Sprite);
        let rankLab = item.getChildByName("rankLab").getComponent(Label);

        let avatarImg = item.getChildByPath("avatarBg/mask/avatar").getComponent(Sprite);

        let rankNumber = Number(data.rank);
        if (!rankNumber) {
            rankNumber = 100;
        }
        if (!isSelf) {
            this.refreshRankItemStyle(item, rankNumber);
        }
        medals.active = rankNumber <= 3;
        rankLab.node.active = rankNumber > 3;

        let isUnranked = isSelf && rankNumber > 100;
        rankLab.string = isUnranked ? "未上榜" : data.rank;
        if (isSelf) {
            rankLab.color = new Color(isUnranked ? "#9B9B9B" : "#FFFFFF");
            rankLab.fontSize = isUnranked ? 40 : 55;
        }
        if (rankNumber <= 3) {
            ccTools.showChildByIdx(medals, rankNumber - 1);
        }

        nameLab.string = data.name;

        if (this.pageIdx == 1) {
            valueImg.node.setScale(1, 1, 1);
            valueLayout.getComponent(Layout).spacingX = 0;
            let rankValues = String(data.score ?? "0,0").split(",");
            let rankId = Number(rankValues[0]);
            let rankScore = Number(rankValues[1]) || 0;
            let rankData = rankConfig.getRankData(rankId);
            ccTools.loadImg(valueImg, imgPath.rankBadge + (rankData?.rankId ?? 0));
            valueLab.string = `${rankConfig.getRankName(rankId)}-${rankScore}`;
        } else {
            valueImg.node.setScale(0.7, 0.7, 1);
            valueLayout.getComponent(Layout).spacingX = -5;
            ccTools.loadImg(valueImg, imgPath.money);
            valueLab.string = this.pageIdx == 0
                ? ccTools.formatMonetaryNum(Number(data.score))
                : `${data.score}`;
        }

        if (data.avatar) {
            //赋值头像
            ccTools.loadUrlImg(avatarImg, data.avatar);
        } else {
            //默认头像
            ccTools.loadImg(avatarImg, imgPath.defAvatar);
        }
    }

    /**刷新列表排名项样式（自身排名不处理） */
    refreshRankItemStyle(item: Node, rankNumber: number) {
        let styleIndex = rankNumber >= 1 && rankNumber <= 3 ? rankNumber - 1 : 3;
        let bg = item.getChildByName("bg").getComponent(Sprite);
        ccTools.loadImg(bg, imgPath.rankItemBg + styleIndex);
    }

    /**渲染排行榜 */
    onListRender(item: any, idx: number) {
        // console.log("渲染排行榜", idx);

        let data: any = {};

        data.rank = this.rankData[idx].rank;
        data.score = this.rankData[idx].value;
        data.name = this.rankData[idx].nickname ? this.rankData[idx].nickname : `用户${this.rankData[idx].uid}`;
        data.avatar = this.rankData[idx].profile;
        this.setRankItemData(item, data);
    }

    /**刷新玩家数据 */
    refreshSelfData() {
        let selfData: any = {};
        selfData.rank = this.selfData.rank;
        selfData.score = this.selfData.value;
        selfData.name = userMgr.nickName ? userMgr.nickName : this.selfData.nickname;
        if (!selfData.name) {
            selfData.name = `用户${this.selfData.uid}`;
        }
        selfData.avatar = userMgr.avatarUrl ? userMgr.avatarUrl : this.selfData.profile;
        this.setRankItemData(this.selfNode, selfData, true);
    }

    /**检测自身玩家数据修改排行榜数据 */
    checkSelfData() {
        if (userMgr.nickName && userMgr.avatarUrl) {
            for (let i = 0; i < this.rankData.length; i++) {
                if (this.rankData[i].uid == this.selfData.uid) {
                    this.rankData[i].profile = userMgr.avatarUrl;
                    this.rankData[i].nickname = userMgr.nickName;
                    break;
                }
            }
        }
    }

    private onPageTouchStart(event: EventTouch) {
        if (!this.tabList.active) {
            return;
        }
        let target = event.target as Node;
        while (target) {
            if (target === this.tabList || target === this.switchBtn) {
                return;
            }
            target = target.parent;
        }
        this.hideTabList();
    }

    hideTabList() {
        this.tabList.active = false;
    }

    ///
    ///点击事件
    ///

    /**点击切换按钮 */
    clickSwitchBtn() {
        this.tabList.active = !this.tabList.active;
    }

    /**点击关闭 */
    clickCloseBtn() {
        this.onClose();
    }

    /**点击页面选项按钮 */
    clickPageBtn(index: number) {
        this.hideTabList();
        if (index == this.pageIdx) {
            return;
        }
        this.pageIdx = index;
        this.refreshPage();
    }

    onClose() {
        uiMgr.closePage(UIPath.UIRank);
    }

    onUI_Close() {
        this.requestId++;
        this.isWaitingData = false;
        this.hideTabList();
    }

}
