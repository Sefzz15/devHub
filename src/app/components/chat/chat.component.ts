import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '../../../pipes/translate.pipe';
import {Component, OnInit, OnDestroy, ViewChild, ElementRef, signal, inject } from '@angular/core';
import * as signalR from '@microsoft/signalr';
import {SessionService} from '../../../services/session.service';
import {AuthService} from '../../../services/auth.service';
import {NotificationService} from '../../../services/notification.service';
import {TranslationService} from '../../../services/translation.service';
import {Router} from '@angular/router';

interface IChatMessage {
  text: string;
  isSender: boolean;
  user?: string;
  system?: boolean;
}

@Component({
  standalone: true,
  imports: [FormsModule, TranslatePipe],
  selector: 'app-chat',
  templateUrl: './chat.component.html',
  styleUrls: ['./chat.component.css'],
})
export class ChatComponent implements OnInit, OnDestroy {
  @ViewChild('chatWindow') private chatWindowRef!: ElementRef;

  @ViewChild('groupInput') set groupInput(input: ElementRef<HTMLInputElement> | undefined) {
    input?.nativeElement.focus();
  }

  private _connection!: signalR.HubConnection;
  private _intentionalDisconnect = false;

  readonly messages = signal<IChatMessage[]>([]);
  readonly messageInput = signal('');
  username: string = '';
  readonly connectedUsers = signal<string[]>([]);
  readonly unreadCount = signal(0);
  inactivityTimeout: any = null;
  readonly currentGroup = signal('');
  readonly chatGroups = signal<string[]>([]);
  readonly newGroup = signal('');
  readonly addingGroup = signal(false);
  readonly showSidebar = signal(false);


  private readonly _sessionService = inject(SessionService);
  private readonly _authService = inject(AuthService);
  private readonly _router = inject(Router);
  private readonly _notification = inject(NotificationService);
  private readonly _translation = inject(TranslationService);

  ngOnInit() {
    this.username = this._sessionService.username;
    document.addEventListener('mousemove', this.resetInactivityTimer);
    document.addEventListener('keydown', this.resetInactivityTimer);
    this.startInactivityTimer();

    const savedUnreadCount = sessionStorage.getItem('unreadCount');
    if (savedUnreadCount) {
      this.unreadCount.set(JSON.parse(savedUnreadCount));
    }

    // Retrieve messages and connected users from sessionStorage
    const savedMessages = sessionStorage.getItem('messages');
    const savedUsers = sessionStorage.getItem('connectedUsers');
    const chatGroups = sessionStorage.getItem('chatGroups');
    if (savedMessages) {
      this.messages.set(JSON.parse(savedMessages));
    }
    if (savedUsers) {
      this.connectedUsers.set(JSON.parse(savedUsers));
    }
    if (chatGroups) {
      this.chatGroups.set(JSON.parse(chatGroups));
    }

    // Create SignalR connection
    this._connection = new signalR.HubConnectionBuilder()
      .withUrl('/chatHub')
      .withAutomaticReconnect()
      .build();

    // Keep the user informed when the chat server connection drops or recovers
    this._connection.onreconnecting(() => {
      this._notification.warn(this._translation.translate('chat.lostConnection'));
    });

    this._connection.onreconnected(() => {
      this._notification.success(this._translation.translate('chat.reconnected'));
    });

    this._connection.onclose(() => {
      if (!this._intentionalDisconnect) {
        this._notification.error(this._translation.translate('chat.disconnected'));
      }
    });

    // Start the connection
    this._connection.start()
      .then(() => {
        console.log('SignalR Connected.');
        this._connection.invoke('UserConnected', this.username)
          .catch(err => console.error('Error notifying server of connection: ', err));

        // Explicitly request groups on load
        this._connection.invoke('GetGroups')
          .then((groups: string[]) => {
            this.chatGroups.set(groups);
            sessionStorage.setItem('chatGroups', JSON.stringify(groups));
          })
          .catch(err => console.error('Error getting groups: ', err));

        // Show the general chat's existing messages on load.
        this.loadMessages(this.currentGroup());
      })
      .catch(err => {
        console.error('SignalR Connection Error: ', err);
        this._notification.error(this._translation.translate('chat.unreachable'));
      });

    // Receive messages — only for the channel we're currently viewing ("" = general).
    this._connection.on('ReceiveMessage', (user: string, message: string, group: string) => {
      if ((group || '') !== this.currentGroup()) return;
      if (user === this.username) return; // our own message is already shown optimistically
      this.messages.update(m => [...m, {user, text: message, isSender: false}]);
      this.unreadCount.update(c => c + 1);
      this.scrollToBottom();
    });

    // Add a user to the list of connected users
    this._connection.on('UserConnected', (user: string) => {
      if (!this.connectedUsers().includes(user)) {
        this.connectedUsers.update(u => [...u, user]);
      }
      this.addNotice(`A wild ${user} appeared!`);
      this.scrollToBottom();
    });

    // Remove a user from the list of connected users
    this._connection.on('UserDisconnected', (user: string) => {
      this.connectedUsers.update(list => list.filter((u) => u !== user));
      this.addNotice(`A wild ${user} disappeared!`);
      this.scrollToBottom();
    });

    // Save the list of connected users to sessionStorage
    this._connection.on('ReceiveConnectedUsers', (users: string[]) => {
      this.connectedUsers.set(users);
    });

    this._connection.on('UserJoinedGroup', (user: string, group: string) => {
      this.addNotice(`${user} joined ${group}`);
      this.scrollToBottom();
    });

    this._connection.on('UserLeftGroup', (user: string, group: string) => {
      this.addNotice(`${user} left ${group}`);
      this.scrollToBottom();
    });

    this._connection.on('ReceiveGroups', (groups: string[]) => {
      this.chatGroups.set([...groups]);
      sessionStorage.setItem('chatGroups', JSON.stringify(this.chatGroups()));
    });

    this._connection.on('GroupDeleted', (group: string) => {
      const notice: IChatMessage = {text: `Group ${group} was deleted`, isSender: false, system: true};
      if (this.currentGroup() === group) {
        // Fall back to the general chat, then show the notice on top of its history.
        this.currentGroup.set('');
        this.loadMessages('').then(() => {
          this.messages.update(m => [...m, notice]);
          this.scrollToBottom();
        });
      } else {
        this.messages.update(m => [...m, notice]);
        this.scrollToBottom();
      }
    });

  }

  sendMessage() {
    const text = this.messageInput().trim();
    if (!text) return;

    const user = this.username;
    const group = this.currentGroup().trim();

    const invoke = group
      ? this._connection.invoke('SendMessageToGroup', user, text, group)
      : this._connection.invoke('SendMessage', user, text);

    invoke.then(() => {
      this.messages.update(m => [...m, {user, text, isSender: true}]);
      this.messageInput.set('');
      this.unreadCount.set(0);
      this.scrollToBottom();
    })
      .catch(err => {
        console.error('Error while sending message: ', err);
        this._notification.error(this._translation.translate('chat.messageNotSent'));
      });
  }


  joinGroup(groupName: string) {
    const groupNameTrimmed = groupName?.trim();
    if (!groupNameTrimmed) return;

    this._connection.invoke('JoinGroup', this.username, groupNameTrimmed)
      .then(() => {
        this.currentGroup.set(groupNameTrimmed);
        this.showSidebar.set(false);
        this.loadMessages(groupNameTrimmed); // show the group's existing messages
      })
      .catch(err => console.error('Error joining group: ', err));
  }

  toggleAddGroup() {
    this.addingGroup.update(open => !open);
    this.newGroup.set('');
  }

  createGroup() {
    this.joinGroup(this.newGroup());
    this.addingGroup.set(false);
    this.newGroup.set('');
  }

  openGeneral() {
    this.showSidebar.set(false);
    if (this.currentGroup()) this.leaveGroup(this.currentGroup());
  }

  leaveGroup(groupName: string) {
    const groupNameTrimmed = groupName?.trim();
    if (!groupNameTrimmed) return;

    this._connection.invoke('LeaveGroup', this.username, groupNameTrimmed)
      .then(() => {
        if (this.currentGroup() === groupNameTrimmed) {
          this.currentGroup.set('');
          this.loadMessages(''); // back to the general chat
        }
      })
      .catch(err => console.error('Error leaving group: ', err));
  }

  deleteGroup(groupName: string) {
    const groupNameTrimmed = groupName?.trim();
    if (!groupNameTrimmed) return;

    this._connection.invoke('DeleteGroup', groupNameTrimmed)
      .catch(err => console.error('Error deleting group: ', err));
  }

  private addNotice(text: string) {
    this.messages.update(m => [...m, {text, isSender: false, system: true}]);
  }

  /** Replace the conversation with the stored history for a channel ("" = general). */
  private loadMessages(group: string) {
    // Clear the previous channel immediately so its messages never bleed into this one,
    // even while the history request is in flight or if it fails.
    this.messages.set([]);
    this.unreadCount.set(0);

    return this._connection.invoke<{ user: string; text: string }[]>('GetMessages', group)
      .then(history => {
        this.messages.set(history.map(m => ({
          user: m.user,
          text: m.text,
          isSender: m.user === this.username,
        })));
        this.scrollToBottom();
      })
      .catch(err => console.error('Error loading messages: ', err));
  }


  startInactivityTimer() {
    this.inactivityTimeout = setTimeout(() => {
      this._notification.warn(this._translation.translate('chat.loggedOutInactivity'));
      this._authService.logout();
      this._router.navigate(['/'])
        .catch(err => console.error('Navigation error: ', err));
    }, 5 * 60 * 1000); // 5 minutes (5 min * 60 sec * 1000 ms)
  }

  resetInactivityTimer = () => {
    clearTimeout(this.inactivityTimeout);
    this.startInactivityTimer();
  }

  private scrollToBottom(): void {
    setTimeout(() => {
      const chatWindow = this.chatWindowRef.nativeElement;
      chatWindow.scrollTop = chatWindow.scrollHeight;
    }, 100); // Slight delay to ensure the DOM updates before scrolling
  }

  markAsRead() {
    this.unreadCount.set(0);
  }

  onInputFocus() {
    this.markAsRead();
  }

  ngOnDestroy() {
    // Save the data before disconnecting
    sessionStorage.setItem('unreadCount', JSON.stringify(this.unreadCount()));
    sessionStorage.setItem('messages', JSON.stringify(this.messages()));
    sessionStorage.setItem('connectedUsers', JSON.stringify(this.connectedUsers()));

    if (this._connection) {
      this._intentionalDisconnect = true;
      this._connection.invoke('UserDisconnected', this.username)
        .catch(err => console.error('Error notifying server of disconnection: ', err));
      this._connection.stop().catch((err) => console.error('Error while stopping connection: ', err));
    }
  }
}
