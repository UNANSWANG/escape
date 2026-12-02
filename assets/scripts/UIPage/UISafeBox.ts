import { _decorator, Node, Label, Color, Layout, UITransform, Sprite, tween, Tween, Vec3, Animation } from 'cc';
import { UIBase } from './UIBase';
import { audioPath, UIPath } from '../manager/pathConfig';
import { audioMgr } from '../manager/audioManager';
import { uiMgr } from '../manager/UIManager';
import { zoomButton } from '../extention/zoomButton';
const { ccclass, property } = _decorator;

@ccclass('UISafeBox')
export class UISafeBox extends UIBase {
    @property(Node)
    closeBtn: Node;

    @property(Node)
    sureBtn: Node;

    @property(Node)
    passwordOrbitList: Node;

    @property(Node)
    selectBox: Node;

    @property(Node)
    selectLine: Node;

    @property(Node)
    sureBoxList: Node;

    @property(Node)
    safeBoxAnim: Node;

    /**密码颜色数组 （正常、选中）*/
    private passwordColorList = ["#5d6772","#21ffaa"];
    /**密码扩展字符数组 */
    private passwordExtendList = [')','?','@','%','￥','#','=','*','+','&','~'];
    /**倍率区间 */
    private speedInterval = [0.85,1.15];
    private scrollSpeed = 200;
    private orbitScrollData: { nodes: Node[]; speed: number; bottom: number; height: number; locked: boolean }[] = [];
    private currentOrbitIndex = 0;
    private errorRemainingTime = 0;
    private passwordZoomScales = new Map<Node, Vec3>();
    private successCallback: (() => void) = null;
    private errorAudioVersion = 0;
    private isSafeBoxAnimPlaying = false;
    /**错误等待时间 */
    private errorWaitTime = 0.5;
    /**偏差 */
    private deviation = 20;
    /**错误边框颜色 */
    private errorBorderColor = "#F74D4D";

    /** 每列的六个候选密码，供后续任务使用。 */
    private passwordList: string[][] = [];
    /** 每列正确密码在候选数组中的索引。 */
    private correctPasswordIndexList: number[] = [];

    protected onLoad(): void {
        this.bindBtn();
        this.resetSafeBoxAnim();
    }

    onUI_Open(data?: { onSuccess?: () => void }) {
        this.errorAudioVersion++;
        this.successCallback = data?.onSuccess ?? null;
        this.initData();
        audioMgr.playSceneLoop(this.node, audioPath.safeBoxPassword);
        audioMgr.resumeSceneLoop(this.node);
    }

    initData() {
        this.resetSafeBoxAnim();
        this.resetPasswordZoom();
        this.passwordList = [];
        this.correctPasswordIndexList = [];
        this.orbitScrollData = [];
        this.currentOrbitIndex = 0;
        this.refreshSureBoxes();
        this.errorRemainingTime = 0;
        this.setBorderColor('#FFFFFF');
        this.refreshSureButton();
        for (const orbit of this.passwordOrbitList.children) {
            const pool = Array.from({ length: 10 + 26 + this.passwordExtendList.length }, (_, index) => index);
            const passwords: string[] = [];
            for (let i = 0; i < orbit.children.length; i++) {
                const poolIndex = Math.floor(Math.random() * pool.length);
                const characterIndex = pool.splice(poolIndex, 1)[0];
                let password: string;
                if (characterIndex < 10) {
                    password = String(characterIndex);
                } else if (characterIndex < 36) {
                    const letter = String.fromCharCode(97 + characterIndex - 10);
                    password = Math.random() < 0.5 ? letter.toUpperCase() : letter;
                } else {
                    password = this.passwordExtendList[characterIndex - 36];
                }
                passwords.push(password);
            }
            const correctIndex = Math.floor(Math.random() * passwords.length);
            this.passwordList.push(passwords);
            this.correctPasswordIndexList.push(correctIndex);
            orbit.children.forEach((passwordNode, index) => {
                passwordNode.active = true;
                const label = passwordNode.getComponentInChildren(Label);
                if (!label) return;
                label.string = passwords[index];
                label.color = new Color(this.passwordColorList[index === correctIndex ? 1 : 0]);
            });
        }
        this.initOrbitScroll();
        this.refreshSelectBox();
    }

    private initOrbitScroll() {
        for (const orbit of this.passwordOrbitList.children) {
            const layout = orbit.getComponent(Layout);
            if (layout) {
                layout.enabled = true;
                layout.updateLayout();
                layout.enabled = false;
            }
            const nodes = orbit.children.slice();
            if (nodes.length === 0) continue;
            const spacing = layout?.spacingY ?? 0;
            const height = nodes.reduce((total, node) => total + node.getComponent(UITransform).height + spacing, 0);
            if (height <= 0) continue;
            const bottom = Math.min(...nodes.map(node => node.position.y - node.getComponent(UITransform).height / 2)) - spacing / 2;
            const multiplier = this.speedInterval[0] + Math.random() * (this.speedInterval[1] - this.speedInterval[0]);
            this.orbitScrollData.push({ nodes, speed: this.scrollSpeed * multiplier, bottom, height, locked: false });
        }
    }

    protected update(deltaTime: number) {
        if (this.errorRemainingTime > 0) {
            const pausedTime = Math.min(deltaTime, this.errorRemainingTime);
            this.errorRemainingTime -= pausedTime;
            if (this.errorRemainingTime > 0) return;
            this.setBorderColor('#FFFFFF');
            this.refreshSureButton();
            deltaTime -= pausedTime;
        }
        for (const orbit of this.orbitScrollData) {
            if (orbit.locked) continue;
            const distance = orbit.speed * deltaTime;
            for (const node of orbit.nodes) {
                const position = node.position;
                const offset = position.y - distance - orbit.bottom;
                const wrappedOffset = ((offset % orbit.height) + orbit.height) % orbit.height;
                node.setPosition(position.x, orbit.bottom + wrappedOffset, position.z);
            }
        }
    }

    onUI_Close() {
        this.errorAudioVersion++;
        audioMgr.stopSceneLoop(this.node);
        this.resetSafeBoxAnim();
        this.successCallback = null;
        this.resetPasswordZoom();
        this.orbitScrollData = [];
        this.errorRemainingTime = 0;
        this.setBorderColor('#FFFFFF');
        this.refreshSureButton();
    }

    bindBtn() {
        const closeButton = this.closeBtn.getComponent(zoomButton) || this.closeBtn.addComponent(zoomButton);
        closeButton.onClick = this.clickCloseBtn.bind(this);
        const sureButton = this.sureBtn.getComponent(zoomButton) || this.sureBtn.addComponent(zoomButton);
        sureButton.setPlayClickSound(false);
        sureButton.onClick = this.clickSureBtn.bind(this);
    }

    clickSureBtn() {
        if (this.errorRemainingTime > 0) return;
        const orbit = this.orbitScrollData[this.currentOrbitIndex];
        if (!orbit || orbit.locked) return;
        const target = orbit.nodes[this.correctPasswordIndexList[this.currentOrbitIndex]];
        if (Math.abs(target.position.y) > this.deviation) {
            this.playPasswordErrorAudio();
            this.errorRemainingTime = this.errorWaitTime;
            this.setBorderColor(this.errorBorderColor);
            this.refreshSureButton();
            return;
        }
        const offset = target.position.y;
        for (const node of orbit.nodes) {
            const position = node.position;
            const relativeY = position.y - offset - orbit.bottom;
            const wrappedY = ((relativeY % orbit.height) + orbit.height) % orbit.height;
            node.setPosition(position.x, orbit.bottom + wrappedY, position.z);
        }
        target.setPosition(target.position.x, 0, target.position.z);
        target.active = false;
        orbit.locked = true;
        const sureBox = this.sureBoxList.children[this.currentOrbitIndex];
        this.currentOrbitIndex++;
        this.refreshSureBoxes();
        this.playSafeBoxAnim();
        const completed = this.currentOrbitIndex === this.orbitScrollData.length;
        audioMgr.playEffect(audioPath.safeBoxPasswordSuccess);
        if (completed) {
            this.errorAudioVersion++;
            audioMgr.stopSceneLoop(this.node);
            audioMgr.playEffect(audioPath.safeBoxOpen);
        }
        const labelNode = sureBox.getComponentInChildren(Label).node;
        this.playPasswordZoom(labelNode, completed ? () => this.completePassword() : undefined);
        this.refreshSelectBox();
    }

    private playPasswordErrorAudio() {
        if (!audioMgr.isEffect) return;
        const version = ++this.errorAudioVersion;
        audioMgr.pauseSceneLoop(this.node);
        audioMgr.playEffect(audioPath.safeBoxPasswordError, uiMgr.resBundle, () => {
            if (this.isValid && version === this.errorAudioVersion && this.node.activeInHierarchy
                && this.currentOrbitIndex < this.orbitScrollData.length) {
                audioMgr.resumeSceneLoop(this.node);
            }
        });
    }

    private completePassword() {
        if (this.isSafeBoxAnimPlaying || this.passwordZoomScales.size > 0) return;
        const callback = this.successCallback;
        this.successCallback = null;
        this.onClose();
        callback?.();
    }

    private playSafeBoxAnim() {
        const animation = this.safeBoxAnim.getComponent(Animation);
        animation.off(Animation.EventType.FINISHED, this.onSafeBoxAnimFinished, this);
        animation.stop();
        this.safeBoxAnim.active = true;
        this.isSafeBoxAnimPlaying = true;
        animation.once(Animation.EventType.FINISHED, this.onSafeBoxAnimFinished, this);
        animation.play();
    }

    private onSafeBoxAnimFinished() {
        this.isSafeBoxAnimPlaying = false;
        this.safeBoxAnim.active = false;
        if (this.orbitScrollData.length > 0 && this.currentOrbitIndex === this.orbitScrollData.length) {
            this.completePassword();
        }
    }

    private resetSafeBoxAnim() {
        const animation = this.safeBoxAnim.getComponent(Animation);
        animation.off(Animation.EventType.FINISHED, this.onSafeBoxAnimFinished, this);
        animation.stop();
        this.isSafeBoxAnimPlaying = false;
        this.safeBoxAnim.active = false;
    }

    private playPasswordZoom(target: Node, onComplete?: () => void) {
        const normalScale = target.scale.clone();
        this.passwordZoomScales.set(target, normalScale);
        tween(target)
            .to(0.1, { scale: normalScale.clone().multiplyScalar(1.5) }, { easing: 'quadOut' })
            .to(0.1, { scale: normalScale }, { easing: 'quadIn' })
            .call(() => {
                this.passwordZoomScales.delete(target);
                onComplete?.();
            })
            .start();
    }

    private resetPasswordZoom() {
        for (const [target, normalScale] of this.passwordZoomScales) {
            Tween.stopAllByTarget(target);
            if (target.isValid) target.setScale(normalScale);
        }
        this.passwordZoomScales.clear();
    }

    private refreshSelectBox() {
        const orbit = this.passwordOrbitList.children[this.currentOrbitIndex];
        if (!orbit) return;
        this.passwordOrbitList.getComponent(Layout)?.updateLayout();
        const position = this.selectBox.parent.getComponent(UITransform).convertToNodeSpaceAR(orbit.worldPosition);
        this.selectBox.setPosition(position.x, this.selectBox.position.y, this.selectBox.position.z);
    }

    private refreshSureBoxes() {
        this.sureBoxList.children.forEach((node, index) => {
            node.active = index < this.currentOrbitIndex;
            if (!node.active) return;
            const label = node.getComponentInChildren(Label);
            if (label) {
                label.string = this.passwordList[index][this.correctPasswordIndexList[index]];
            }
        });
    }

    private refreshSureButton() {
        const waiting = this.errorRemainingTime > 0;
        const sure = this.sureBtn.getChildByName('sure');
        const error = this.sureBtn.getChildByName('error');
        if (sure) sure.active = !waiting;
        if (error) error.active = waiting;
    }

    private setBorderColor(color: string) {
        for (const node of [this.selectBox, this.selectLine]) {
            const sprite = node?.getComponent(Sprite);
            if (sprite) sprite.color = new Color(color);
        }
    }

    ///
    ///点击事件
    ///

    /**点击关闭 */
    clickCloseBtn() {
        this.onClose();
    }

    onClose() {
        uiMgr.closePage(UIPath.UISafeBox);
    }
}


